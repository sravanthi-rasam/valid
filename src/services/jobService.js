import { v4 as uuidv4 } from 'uuid';
import { getJobsCollection, getJobVisibilitySettingsCollection, getJobCandidatesCollection, getCandidatesCollection } from '../db/index.js';
import { find, findOne, insertOne, updateOne, deleteOne } from '../db/mysql.js';
import { listCandidatesForJob } from './jobCandidateService.js';

/**
 * Create a new job with visibility settings
 */
export async function createJob(organizationId, jobData, userId) {
  const jobsCollection = await getJobsCollection(organizationId);
  const visibilityCollection = await getJobVisibilitySettingsCollection(organizationId);
  
  // Validate required fields
  const missingFields = [];
  if (!jobData.title || jobData.title.trim() === '') {
    missingFields.push('title');
  }
  if (!userId) {
    missingFields.push('userId');
  }
  
  if (missingFields.length > 0) {
    throw new Error(`Missing required fields: ${missingFields.join(', ')}`);
  }
  
  const jobId = uuidv4();
  const now = new Date();
  
  // Parse date strings to Date objects
  const applicationDeadline = jobData.deadline ? new Date(jobData.deadline) : null;
  const postedAt = jobData.postedAt ? new Date(jobData.postedAt) : now;
  
  // Parse comma-separated strings to arrays
  const publishPlatforms = jobData.publishPlatforms 
    ? jobData.publishPlatforms.split(',').map(p => p.trim()).filter(Boolean).join(',')
    : null;
  
  // Helper function to safely parse integers
  const safeParseInt = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = parseInt(value);
    return isNaN(parsed) ? null : parsed;
  };
  
  // Helper function to safely parse floats
  const safeParseFloat = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = parseFloat(value);
    return isNaN(parsed) ? null : parsed;
  };
  
  const jobDoc = {
    id: jobId,
    title: jobData.title || '',
    category: jobData.category || null,
    experience_min: safeParseInt(jobData.experienceMin),
    experience_max: safeParseInt(jobData.experienceMax),
    openings: safeParseInt(jobData.openings),
    ctc_min: safeParseFloat(jobData.ctcMin),
    ctc_max: safeParseFloat(jobData.ctcMax),
    location: jobData.location || null,
    work_mode: jobData.workMode || null,
    job_type: jobData.jobType || null,
    application_deadline: applicationDeadline,
    priority_level: jobData.priority || null,
    company: jobData.company || null,
    description: jobData.description || null,
    skills: jobData.skills || null,
    education: jobData.education || null,
    benefits: jobData.benefits || null,
    tags: jobData.tags || null,
    apply_method: jobData.applyMethod || 'internal',
    application_link: jobData.applicationLink || null,
    job_status: jobData.jobStatus || 'Active',
    requirement_category: jobData.requirementCategory || null,
    customer_reference_id: jobData.customerReferenceId || null,
    manager_name: jobData.managerName || null,
    spoc_email: jobData.spocEmail || null,
    spoc_phone: jobData.spocPhone || null,
    internal_remarks: jobData.remarks || null,
    work_shift: jobData.workShift || null,
    notice_period: jobData.noticePeriod || null,
    publish_platforms: publishPlatforms,
    show_to_candidates: jobData.showToCandidates !== undefined ? (jobData.showToCandidates ? 1 : 0) : 1,
    created_by: userId,
    views: 0,
    applications: 0,
    posted_at: postedAt,
    created_at: now,
    updated_at: now
  };
  
  await insertOne(jobsCollection, jobDoc);
  
  // Create visibility settings
  const visibilityId = uuidv4();
  const visibleFields = jobData.visibleFields || {};
  const visibilityDoc = {
    id: visibilityId,
    job_id: jobId,
    show_title: visibleFields.title !== undefined ? visibleFields.title : true,
    show_category: visibleFields.category !== undefined ? visibleFields.category : true,
    show_experience: visibleFields.experience !== undefined ? visibleFields.experience : true,
    show_openings: visibleFields.openings !== undefined ? visibleFields.openings : true,
    show_ctc: visibleFields.ctc !== undefined ? visibleFields.ctc : true,
    show_location: visibleFields.location !== undefined ? visibleFields.location : true,
    show_work_mode: visibleFields.workMode !== undefined ? visibleFields.workMode : true,
    show_job_type: visibleFields.jobType !== undefined ? visibleFields.jobType : true,
    show_description: visibleFields.description !== undefined ? visibleFields.description : true,
    show_skills: visibleFields.skills !== undefined ? visibleFields.skills : true,
    show_deadline: visibleFields.deadline !== undefined ? visibleFields.deadline : true,
    show_priority: visibleFields.priority !== undefined ? visibleFields.priority : true,
    show_company: visibleFields.company !== undefined ? visibleFields.company : true,
    show_education: visibleFields.education !== undefined ? visibleFields.education : true,
    show_benefits: visibleFields.benefits !== undefined ? visibleFields.benefits : true,
    show_tags: visibleFields.tags !== undefined ? visibleFields.tags : true,
    show_work_shift: visibleFields.workShift !== undefined ? visibleFields.workShift : true,
    show_notice_period: visibleFields.noticePeriod !== undefined ? visibleFields.noticePeriod : true,
    show_publish_platforms: visibleFields.publishPlatforms !== undefined ? visibleFields.publishPlatforms : true,
    created_at: now,
    updated_at: now
  };
  
  await insertOne(visibilityCollection, visibilityDoc);
  
  return { ...jobDoc, visibleFields: visibilityDoc };
}

/**
 * Get all jobs for an organization
 */
export async function getAllJobs(organizationId) {
  const jobsCollection = await getJobsCollection(organizationId);
  const visibilityCollection = await getJobVisibilitySettingsCollection(organizationId);
  const jobCandidatesCollection = await getJobCandidatesCollection(organizationId);
  
  const jobs = await find(jobsCollection, {}, { posted_at: 'DESC' });
  
  // Get candidate counts for all jobs
  const jobIds = jobs.map(job => job.id);
  let allJobCandidates = [];
  if (jobIds.length > 0) {
    // Fetch candidates for all jobs using $in operator
    allJobCandidates = await find(jobCandidatesCollection, { job_id: { $in: jobIds } });
  }
  
  const candidateCountsByJob = {};
  allJobCandidates.forEach(link => {
    if (!candidateCountsByJob[link.job_id]) {
      candidateCountsByJob[link.job_id] = 0;
    }
    candidateCountsByJob[link.job_id]++;
  });
  
  // Fetch visibility settings for each job
  const jobsWithVisibility = await Promise.all(
    jobs.map(async (job) => {
      const visibility = await findOne(visibilityCollection, { job_id: job.id });
      const jobResponse = formatJobResponse(job, visibility);
      // Update applications count from actual candidate count
      jobResponse.applications = candidateCountsByJob[job.id] || 0;
      // Don't include candidates in list view to keep it lightweight - they'll be fetched when viewing the job
      jobResponse.candidates = [];
      return jobResponse;
    })
  );
  
  return jobsWithVisibility;
}

/**
 * Get all jobs visible to candidates
 * Returns ALL jobs added by superadmin (no filtering by show_to_candidates)
 * Filters fields based on visibleFields permissions
 */
export async function getCandidateVisibleJobs(organizationId) {
  const jobsCollection = await getJobsCollection(organizationId);
  const visibilityCollection = await getJobVisibilitySettingsCollection(organizationId);
  const jobCandidatesCollection = await getJobCandidatesCollection(organizationId);
  
  // Get ALL jobs (no filtering by show_to_candidates)
  // All jobs added by superadmin should be visible to all candidates
  const allJobs = await find(jobsCollection, {});
  const jobs = allJobs
    .sort((a, b) => {
      // Sort by posted_at descending (most recent first)
      const dateA = a.posted_at ? new Date(a.posted_at).getTime() : 0;
      const dateB = b.posted_at ? new Date(b.posted_at).getTime() : 0;
      return dateB - dateA;
    });
  
  // Get candidate counts for all jobs
  const jobIds = jobs.map(job => job.id);
  let allJobCandidates = [];
  if (jobIds.length > 0) {
    allJobCandidates = await find(jobCandidatesCollection, { job_id: { $in: jobIds } });
  }
  
  const candidateCountsByJob = {};
  allJobCandidates.forEach(link => {
    if (!candidateCountsByJob[link.job_id]) {
      candidateCountsByJob[link.job_id] = 0;
    }
    candidateCountsByJob[link.job_id]++;
  });
  
  // Fetch visibility settings and filter fields based on permissions
  const candidateVisibleJobs = await Promise.all(
    jobs.map(async (job) => {
      const visibility = await findOne(visibilityCollection, { job_id: job.id });
      const jobResponse = formatJobResponse(job, visibility);
      jobResponse.applications = candidateCountsByJob[job.id] || 0;
      jobResponse.candidates = [];
      
      // Filter fields based on visibleFields permissions
      const visibleFields = jobResponse.visibleFields || {};
      const filteredJob = {
        id: jobResponse.id,
        title: visibleFields.title !== false ? jobResponse.title : '',
        category: visibleFields.category !== false ? jobResponse.category : '',
        experienceMin: visibleFields.experience !== false ? jobResponse.experienceMin : '',
        experienceMax: visibleFields.experience !== false ? jobResponse.experienceMax : '',
        openings: visibleFields.openings !== false ? jobResponse.openings : '',
        ctcMin: visibleFields.ctc !== false ? jobResponse.ctcMin : '',
        ctcMax: visibleFields.ctc !== false ? jobResponse.ctcMax : '',
        location: visibleFields.location !== false ? jobResponse.location : '',
        workMode: visibleFields.workMode !== false ? jobResponse.workMode : '',
        jobType: visibleFields.jobType !== false ? jobResponse.jobType : '',
        description: visibleFields.description !== false ? jobResponse.description : '',
        skills: visibleFields.skills !== false ? jobResponse.skills : '',
        deadline: visibleFields.deadline !== false ? jobResponse.deadline : '',
        company: visibleFields.company !== false ? jobResponse.company : '',
        education: visibleFields.education !== false ? jobResponse.education : '',
        benefits: visibleFields.benefits !== false ? jobResponse.benefits : '',
        tags: visibleFields.tags !== false ? jobResponse.tags : '',
        workShift: visibleFields.workShift !== false ? jobResponse.workShift : '',
        noticePeriod: visibleFields.noticePeriod !== false ? jobResponse.noticePeriod : '',
        postedAt: jobResponse.postedAt,
        applications: jobResponse.applications,
        visibleFields: visibleFields
      };
      
      return filteredJob;
    })
  );
  
  return candidateVisibleJobs;
}

/**
 * Get a single job by ID
 */
export async function getJobById(organizationId, jobId) {
  const jobsCollection = await getJobsCollection(organizationId);
  const visibilityCollection = await getJobVisibilitySettingsCollection(organizationId);
  
  const job = await findOne(jobsCollection, { id: jobId });
  if (!job) {
    return null;
  }
  
  const visibility = await findOne(visibilityCollection, { job_id: jobId });
  const jobResponse = formatJobResponse(job, visibility);
  
  // Fetch candidates for this job
  try {
    const candidates = await listCandidatesForJob(organizationId, jobId);
    jobResponse.candidates = candidates.map((candidate, index) => ({
      id: index + 1, // Frontend expects numeric ID
      candidateId: candidate.id,
      name: candidate.name || '',
      email: candidate.email || '',
      phone: candidate.phoneNumber || '',
      appliedOn: candidate.createdAt ? formatDate(candidate.createdAt) : formatDate(new Date()),
      stage: candidate.status === 'submitted' ? 'Screening' : (candidate.status || 'Screening'),
      status: candidate.status === 'submitted' ? 'In Review' : (candidate.status || 'In Review'),
      resume: null,
      jobFit: null,
      verificationSummary: null,
      statusNotes: {}
    }));
  } catch (error) {
    console.error('Error fetching candidates for job:', error);
    jobResponse.candidates = [];
  }
  
  return jobResponse;
}

/**
 * Update a job
 */
export async function updateJob(organizationId, jobId, jobData) {
  const jobsCollection = await getJobsCollection(organizationId);
  const visibilityCollection = await getJobVisibilitySettingsCollection(organizationId);
  
  const existingJob = await findOne(jobsCollection, { id: jobId });
  if (!existingJob) {
    throw new Error('Job not found');
  }
  
  const updateDoc = {
    updated_at: new Date()
  };
  
  // Update job fields
  if (jobData.title !== undefined) updateDoc.title = jobData.title;
  if (jobData.category !== undefined) updateDoc.category = jobData.category;
  if (jobData.experienceMin !== undefined) updateDoc.experience_min = parseInt(jobData.experienceMin);
  if (jobData.experienceMax !== undefined) updateDoc.experience_max = parseInt(jobData.experienceMax);
  if (jobData.openings !== undefined) updateDoc.openings = parseInt(jobData.openings);
  if (jobData.ctcMin !== undefined) updateDoc.ctc_min = parseFloat(jobData.ctcMin);
  if (jobData.ctcMax !== undefined) updateDoc.ctc_max = parseFloat(jobData.ctcMax);
  if (jobData.location !== undefined) updateDoc.location = jobData.location;
  if (jobData.workMode !== undefined) updateDoc.work_mode = jobData.workMode;
  if (jobData.jobType !== undefined) updateDoc.job_type = jobData.jobType;
  if (jobData.deadline !== undefined) updateDoc.application_deadline = jobData.deadline ? new Date(jobData.deadline) : null;
  if (jobData.priority !== undefined) updateDoc.priority_level = jobData.priority;
  if (jobData.company !== undefined) updateDoc.company = jobData.company;
  if (jobData.description !== undefined) updateDoc.description = jobData.description;
  if (jobData.skills !== undefined) updateDoc.skills = jobData.skills;
  if (jobData.education !== undefined) updateDoc.education = jobData.education;
  if (jobData.benefits !== undefined) updateDoc.benefits = jobData.benefits;
  if (jobData.tags !== undefined) updateDoc.tags = jobData.tags;
  if (jobData.applyMethod !== undefined) updateDoc.apply_method = jobData.applyMethod;
  if (jobData.applicationLink !== undefined) updateDoc.application_link = jobData.applicationLink;
  if (jobData.jobStatus !== undefined) updateDoc.job_status = jobData.jobStatus;
  if (jobData.requirementCategory !== undefined) updateDoc.requirement_category = jobData.requirementCategory;
  if (jobData.customerReferenceId !== undefined) updateDoc.customer_reference_id = jobData.customerReferenceId;
  if (jobData.managerName !== undefined) updateDoc.manager_name = jobData.managerName;
  if (jobData.spocEmail !== undefined) updateDoc.spoc_email = jobData.spocEmail;
  if (jobData.spocPhone !== undefined) updateDoc.spoc_phone = jobData.spocPhone;
  if (jobData.remarks !== undefined) updateDoc.internal_remarks = jobData.remarks;
  if (jobData.workShift !== undefined) updateDoc.work_shift = jobData.workShift;
  if (jobData.noticePeriod !== undefined) updateDoc.notice_period = jobData.noticePeriod;
  if (jobData.publishPlatforms !== undefined) {
    updateDoc.publish_platforms = jobData.publishPlatforms 
      ? jobData.publishPlatforms.split(',').map(p => p.trim()).filter(Boolean).join(',')
      : null;
  }
  if (jobData.showToCandidates !== undefined) updateDoc.show_to_candidates = jobData.showToCandidates;
  
  await updateOne(jobsCollection, { id: jobId }, updateDoc);
  
  // Update visibility settings if provided
  if (jobData.visibleFields) {
    const visibilityUpdate = {
      updated_at: new Date()
    };
    
    if (jobData.visibleFields.title !== undefined) visibilityUpdate.show_title = jobData.visibleFields.title;
    if (jobData.visibleFields.category !== undefined) visibilityUpdate.show_category = jobData.visibleFields.category;
    if (jobData.visibleFields.experience !== undefined) visibilityUpdate.show_experience = jobData.visibleFields.experience;
    if (jobData.visibleFields.openings !== undefined) visibilityUpdate.show_openings = jobData.visibleFields.openings;
    if (jobData.visibleFields.ctc !== undefined) visibilityUpdate.show_ctc = jobData.visibleFields.ctc;
    if (jobData.visibleFields.location !== undefined) visibilityUpdate.show_location = jobData.visibleFields.location;
    if (jobData.visibleFields.workMode !== undefined) visibilityUpdate.show_work_mode = jobData.visibleFields.workMode;
    if (jobData.visibleFields.jobType !== undefined) visibilityUpdate.show_job_type = jobData.visibleFields.jobType;
    if (jobData.visibleFields.description !== undefined) visibilityUpdate.show_description = jobData.visibleFields.description;
    if (jobData.visibleFields.skills !== undefined) visibilityUpdate.show_skills = jobData.visibleFields.skills;
    if (jobData.visibleFields.deadline !== undefined) visibilityUpdate.show_deadline = jobData.visibleFields.deadline;
    if (jobData.visibleFields.priority !== undefined) visibilityUpdate.show_priority = jobData.visibleFields.priority;
    if (jobData.visibleFields.company !== undefined) visibilityUpdate.show_company = jobData.visibleFields.company;
    if (jobData.visibleFields.education !== undefined) visibilityUpdate.show_education = jobData.visibleFields.education;
    if (jobData.visibleFields.benefits !== undefined) visibilityUpdate.show_benefits = jobData.visibleFields.benefits;
    if (jobData.visibleFields.tags !== undefined) visibilityUpdate.show_tags = jobData.visibleFields.tags;
    if (jobData.visibleFields.workShift !== undefined) visibilityUpdate.show_work_shift = jobData.visibleFields.workShift;
    if (jobData.visibleFields.noticePeriod !== undefined) visibilityUpdate.show_notice_period = jobData.visibleFields.noticePeriod;
    if (jobData.visibleFields.publishPlatforms !== undefined) visibilityUpdate.show_publish_platforms = jobData.visibleFields.publishPlatforms;
    
    await updateOne(visibilityCollection, { job_id: jobId }, visibilityUpdate);
  }
  
  return await getJobById(organizationId, jobId);
}

/**
 * Delete a job
 */
export async function deleteJob(organizationId, jobId) {
  const jobsCollection = await getJobsCollection(organizationId);
  
  const job = await findOne(jobsCollection, { id: jobId });
  if (!job) {
    throw new Error('Job not found');
  }
  
  // Visibility settings will be deleted automatically due to CASCADE
  await deleteOne(jobsCollection, { id: jobId });
  
  return true;
}

/**
 * Format job response with visibility settings
 */
function formatJobResponse(job, visibility) {
  return {
    id: job.id,
    title: job.title || '',
    category: job.category || '',
    experienceMin: job.experience_min ? String(job.experience_min) : '',
    experienceMax: job.experience_max ? String(job.experience_max) : '',
    openings: job.openings ? String(job.openings) : '',
    ctcMin: job.ctc_min ? String(job.ctc_min) : '',
    ctcMax: job.ctc_max ? String(job.ctc_max) : '',
    location: job.location || '',
    workMode: job.work_mode || '',
    jobType: job.job_type || '',
    description: job.description || '',
    skills: job.skills || '',
    deadline: job.application_deadline ? formatDate(job.application_deadline) : '',
    priority: job.priority_level || '',
    company: job.company || '',
    education: job.education || '',
    benefits: job.benefits || '',
    tags: job.tags || '',
    applyMethod: job.apply_method || 'internal',
    applicationLink: job.application_link || '',
    jobStatus: job.job_status || 'Active',
    requirementCategory: job.requirement_category || '',
    customerReferenceId: job.customer_reference_id || '',
    managerName: job.manager_name || '',
    spocEmail: job.spoc_email || '',
    spocPhone: job.spoc_phone || '',
    remarks: job.internal_remarks || '',
    workShift: job.work_shift || '',
    noticePeriod: job.notice_period || '',
    publishPlatforms: job.publish_platforms || '',
    showToCandidates: job.show_to_candidates !== undefined ? job.show_to_candidates : true,
    visibleFields: visibility ? {
      title: visibility.show_title !== undefined ? visibility.show_title : true,
      category: visibility.show_category !== undefined ? visibility.show_category : true,
      experience: visibility.show_experience !== undefined ? visibility.show_experience : true,
      openings: visibility.show_openings !== undefined ? visibility.show_openings : true,
      ctc: visibility.show_ctc !== undefined ? visibility.show_ctc : true,
      location: visibility.show_location !== undefined ? visibility.show_location : true,
      workMode: visibility.show_work_mode !== undefined ? visibility.show_work_mode : true,
      jobType: visibility.show_job_type !== undefined ? visibility.show_job_type : true,
      description: visibility.show_description !== undefined ? visibility.show_description : true,
      skills: visibility.show_skills !== undefined ? visibility.show_skills : true,
      deadline: visibility.show_deadline !== undefined ? visibility.show_deadline : true,
      priority: visibility.show_priority !== undefined ? visibility.show_priority : true,
      company: visibility.show_company !== undefined ? visibility.show_company : true,
      education: visibility.show_education !== undefined ? visibility.show_education : true,
      benefits: visibility.show_benefits !== undefined ? visibility.show_benefits : true,
      tags: visibility.show_tags !== undefined ? visibility.show_tags : true,
      workShift: visibility.show_work_shift !== undefined ? visibility.show_work_shift : true,
      noticePeriod: visibility.show_notice_period !== undefined ? visibility.show_notice_period : true,
      publishPlatforms: visibility.show_publish_platforms !== undefined ? visibility.show_publish_platforms : true
    } : {
      title: true, category: true, experience: true, openings: true, ctc: true,
      location: true, workMode: true, jobType: true, description: true, skills: true,
      deadline: true, priority: true, company: true, education: true, benefits: true,
      tags: true, workShift: true, noticePeriod: true, publishPlatforms: true
    },
    candidates: [], // Will be populated from job_candidates table if needed
    postedAt: job.posted_at ? formatDate(job.posted_at) : '',
    views: job.views || 0,
    applications: job.applications || 0
  };
}

/**
 * Format date to YYYY-MM-DD
 */
function formatDate(date) {
  if (!date) return '';
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

