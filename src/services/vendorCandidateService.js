import { getJobCandidatesCollection, getCandidatesCollection, getJobsCollection } from '../db/index.js';
import { findOne, find } from '../db/mysql.js';
import { resolveOrganizationId } from '../utils/organizationResolver.js';

function formatVendorCandidate(candidate, jobLink) {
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

export async function listCandidatesForVendor(organizationId, vendorId, requester) {
  const resolvedOrgId = await resolveOrganizationId(organizationId);

  // Vendor users can only access their own vendor ID
  if (requester.userType === 'VENDOR_USER') {
    if (!requester.vendorId) {
      throw new Error('Vendor ID missing in token');
    }
    if (requester.vendorId !== vendorId) {
      throw new Error('Cannot access another vendor\'s candidates');
    }
  }

  const jobCandidatesCollection = await getJobCandidatesCollection(resolvedOrgId);
  const candidatesCollection = await getCandidatesCollection(resolvedOrgId);

  const jobLinks = await find(jobCandidatesCollection, { vendor_id: vendorId });
  if (jobLinks.length === 0) {
    return [];
  }

  const candidateIds = jobLinks.map(link => link.candidate_id);
  const candidates = await find(candidatesCollection, { id: { $in: candidateIds } });
  const candidateMap = new Map(candidates.map(candidate => [candidate.id, candidate]));

  return jobLinks
    .map(link => {
      const candidate = candidateMap.get(link.candidate_id);
      return candidate ? formatVendorCandidate(candidate, link) : null;
    })
    .filter(Boolean);
}


