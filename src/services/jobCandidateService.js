import { v4 as uuidv4 } from 'uuid';
import { getJobsCollection, getCandidatesCollection, getVendorsCollection, getJobCandidatesCollection } from '../db/index.js';
import { findOne, insertOne, find, updateOne } from '../db/mysql.js';
import { resolveOrganizationId } from '../utils/organizationResolver.js';

function formatJobRecord(job, candidateCount = 0) {
  return {
    id: job.id || job._id || job.id,
    title: job.title,
    description: job.description,
    clientId: job.client_id,
    vendorId: job.vendor_id,
    createdBy: job.created_by,
    status: job.status,
    jobType: job.job_type,
    location: job.location,
    salaryRange: job.salary_range,
    jobCode: job.tenant_job_code,
    candidateCount,
    createdAt: job.created_at,
    updatedAt: job.updated_at
  };
}

export async function createSimpleJobForAdmin(organizationId, adminUserId, payload, options = {}) {
  // Resolve organizationId if it's a tenantId or other identifier
  const resolvedOrgId = await resolveOrganizationId(organizationId);
  const jobsCollection = await getJobsCollection(resolvedOrgId);
  const usersCollection = await getUsersCollection(resolvedOrgId);

  // Verify the createdBy user exists in this organization's database
  // If not found, find an admin user in this organization
  let createdByUserId = adminUserId;
  const createdByUser = await findOne(usersCollection, { id: adminUserId });
  
  if (!createdByUser) {
    // User doesn't exist in this organization, find an admin user
    const adminUser = await findOne(usersCollection, { 
      user_type: 'ADMIN',
      status: 'active'
    });
    
    if (!adminUser) {
      throw new Error(`User with ID ${adminUserId} not found in this organization's database, and no admin user found. Please provide a valid user ID that exists in this organization.`);
    }
    
    createdByUserId = adminUser.id;
    console.log(`[Job Creation] User ${adminUserId} not found in org ${resolvedOrgId}, using admin user ${createdByUserId} instead`);
  }

  let vendorId = options.vendorId || null;
  if (vendorId) {
    const vendorsCollection = await getVendorsCollection(resolvedOrgId);
    const vendor = await findOne(vendorsCollection, { id: vendorId });
    if (!vendor) {
      throw new Error('Vendor not found in this organization');
    }
  }

  const jobRecord = {
    id: uuidv4(),
    title: payload.title,
    description: payload.description || '',
    client_id: payload.clientId || null,
    vendor_id: vendorId || null,
    created_by: createdByUserId, // Use verified user ID from this organization
    status: payload.status || 'draft',
    job_type: payload.jobType || null,
    location: payload.location || null,
    salary_range: payload.salaryRange || null,
    tenant_job_code: payload.jobCode || null,
    created_at: new Date(),
    updated_at: new Date()
  };

  await insertOne(jobsCollection, jobRecord);
  return formatJobRecord(jobRecord);
}

export async function listSimpleJobsWithCandidates(organizationId, options = {}) {
  // Resolve organizationId if it's a tenantId or other identifier
  const resolvedOrgId = await resolveOrganizationId(organizationId);
  const jobsCollection = await getJobsCollection(resolvedOrgId);
  const jobCandidatesCollection = await getJobCandidatesCollection(resolvedOrgId);

  const jobQuery = {};
  if (options.vendorId) {
    jobQuery.vendor_id = options.vendorId;
  }

  const jobs = await find(jobsCollection, jobQuery);

  let jobCandidates = [];
  if (jobs.length > 0) {
    const jobIds = jobs.map(job => job.id);
    jobCandidates = await find(jobCandidatesCollection, {
      job_id: { $in: jobIds }
    });
  }

  const candidateByJob = jobCandidates.reduce((acc, link) => {
    acc[link.job_id] = (acc[link.job_id] || 0) + 1;
    return acc;
  }, {});

  return jobs.map(job => formatJobRecord(job, candidateByJob[job.id] || 0));
}

export async function listJobsWithCandidateDetails(organizationId, options = {}) {
  const resolvedOrgId = await resolveOrganizationId(organizationId);
  const jobsCollection = await getJobsCollection(resolvedOrgId);
  const jobCandidatesCollection = await getJobCandidatesCollection(resolvedOrgId);
  const candidatesCollection = await getCandidatesCollection(resolvedOrgId);

  const jobQuery = {};
  if (options.vendorId) {
    jobQuery.vendor_id = options.vendorId;
  }

  const jobs = await find(jobsCollection, jobQuery);
  if (jobs.length === 0) {
    return [];
  }

  const jobIds = jobs.map(job => job.id);
  const jobCandidateQuery = {
    job_id: { $in: jobIds }
  };
  if (options.vendorId) {
    jobCandidateQuery.vendor_id = options.vendorId;
  }

  const jobLinks = await find(jobCandidatesCollection, jobCandidateQuery);
  if (jobLinks.length === 0) {
    return jobs.map(job => ({
      job: formatJobRecord(job, 0),
      candidateCount: 0,
      candidates: []
    }));
  }

  const candidateIds = [...new Set(jobLinks.map(link => link.candidate_id))];
  const candidates = await find(candidatesCollection, { id: { $in: candidateIds } });
  const candidateMap = new Map(candidates.map(candidate => [candidate.id, candidate]));

  const linksByJob = jobLinks.reduce((acc, link) => {
    if (!acc[link.job_id]) {
      acc[link.job_id] = [];
    }
    acc[link.job_id].push(link);
    return acc;
  }, {});

  return jobs.map(job => {
    const links = linksByJob[job.id] || [];
    const candidatesForJob = links
      .map(link => {
        const candidate = candidateMap.get(link.candidate_id);
        return candidate ? formatCandidateRecord(candidate, link) : null;
      })
      .filter(Boolean);

    return {
      job: formatJobRecord(job, candidatesForJob.length),
      candidateCount: candidatesForJob.length,
      candidates: candidatesForJob
    };
  });
}

function formatCandidateRecord(candidate, jobLink) {
  return {
    id: candidate.id,
    jobCandidateId: jobLink.id,
    jobId: jobLink.job_id,
    vendorId: jobLink.vendor_id,
    clientId: candidate.client_id,
    name: candidate.name,
    email: candidate.email,
    phoneNumber: candidate.phone_number,
    status: jobLink.status,
    candidateStatus: candidate.status,
    notes: jobLink.notes || candidate.notes,
    createdAt: jobLink.created_at,
    updatedAt: jobLink.updated_at
  };
}

export async function createCandidateForJob(organizationId, jobId, requester, payload) {
  // Resolve organizationId if it's a tenantId or other identifier
  const resolvedOrgId = await resolveOrganizationId(organizationId);
  const jobsCollection = await getJobsCollection(resolvedOrgId);
  const job = await findOne(jobsCollection, { id: jobId });
  if (!job) {
    throw new Error('Job not found');
  }

  const vendorsCollection = await getVendorsCollection(resolvedOrgId);
  let vendorId = job.vendor_id || null;

  if (requester.userType === 'VENDOR_USER') {
    if (!requester.vendorId) {
      throw new Error('Vendor ID missing in token');
    }
    if (job.vendor_id && job.vendor_id !== requester.vendorId) {
      throw new Error('Job is assigned to another vendor');
    }
    vendorId = requester.vendorId;
  } else {
    vendorId = payload.vendorId || vendorId;
    if (!vendorId) {
      throw new Error('vendorId is required when job is not tied to a vendor');
    }
    const vendor = await findOne(vendorsCollection, { id: vendorId });
    if (!vendor) {
      throw new Error('Vendor not found for this organization');
    }
  }

  const candidatesCollection = await getCandidatesCollection(resolvedOrgId);
  let candidate = await findOne(candidatesCollection, { email: payload.email });
  if (candidate) {
    // update vendor/client info if missing
    const updates = {};
    if (!candidate.vendor_id && vendorId) updates.vendor_id = vendorId;
    if (!candidate.client_id && payload.clientId) updates.client_id = payload.clientId;
    if (Object.keys(updates).length > 0) {
      updates.updated_at = new Date();
      await updateOne(candidatesCollection, { id: candidate.id }, updates);
      candidate = { ...candidate, ...updates };
    }
  } else {
    candidate = {
      id: uuidv4(),
      name: payload.name,
      email: payload.email,
      phone_number: payload.phoneNumber || null,
      vendor_id: vendorId,
      client_id: payload.clientId || null,
      status: payload.candidateStatus || 'active',
      notes: payload.notes || null,
      created_at: new Date(),
      updated_at: new Date()
    };
    await insertOne(candidatesCollection, candidate);
  }

  // Organization candidates don't need login credentials - they're just data records
  // Only global candidates (superadmin) need registration/login

  const jobCandidatesCollection = await getJobCandidatesCollection(resolvedOrgId);

  const existingLink = await findOne(jobCandidatesCollection, {
    job_id: jobId,
    candidate_id: candidate.id
  });

  if (existingLink) {
    throw new Error('Candidate already linked to this job');
  }

  const jobCandidateRecord = {
    id: uuidv4(),
    job_id: jobId,
    candidate_id: candidate.id,
    vendor_id: vendorId,
    status: payload.status || 'submitted',
    notes: payload.notes || null,
    created_at: new Date(),
    updated_at: new Date()
  };

  await insertOne(jobCandidatesCollection, jobCandidateRecord);

  return formatCandidateRecord(candidate, jobCandidateRecord);
}

export async function listCandidatesForJob(organizationId, jobId) {
  // Resolve organizationId if it's a tenantId or other identifier
  const resolvedOrgId = await resolveOrganizationId(organizationId);
  const jobCandidatesCollection = await getJobCandidatesCollection(resolvedOrgId);
  const candidatesCollection = await getCandidatesCollection(resolvedOrgId);

  const jobLinks = await find(jobCandidatesCollection, { job_id: jobId });
  if (jobLinks.length === 0) {
    return [];
  }

  const candidateIds = jobLinks.map(link => link.candidate_id);
  const candidates = await find(candidatesCollection, { id: { $in: candidateIds } });
  const candidateMap = new Map(candidates.map(candidate => [candidate.id, candidate]));

  return jobLinks
    .map(link => {
      const candidate = candidateMap.get(link.candidate_id);
      return candidate ? formatCandidateRecord(candidate, link) : null;
    })
    .filter(Boolean);
}

