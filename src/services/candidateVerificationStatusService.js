import { v4 as uuidv4 } from 'uuid';
import { getCandidateVerificationStatusCollection } from '../db/index.js';
import { findOne, insertOne, updateOne } from '../db/mysql.js';

/**
 * Get or create verification status for a candidate
 * @param {string} candidateId - Candidate ID (userid)
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Verification status record
 */
export async function getOrCreateVerificationStatus(candidateId, organizationId = 'superadmin') {
  const statusCollection = await getCandidateVerificationStatusCollection(organizationId);
  
  // Check if status record exists
  const status = await findOne(statusCollection, { userid: candidateId });
  
  if (status) {
    return status;
  }
  
  // Create new status record
  const newStatus = {
    id: uuidv4(),
    userid: candidateId,
    reverification_status: 0,
    verification_status: 0,
    fullyverify_status: 0,
    education_verify: 0,
    experience_verify: 0,
    pvc_verify: 0,
    education: 0,
    experience: 0,
    pvc: 0,
    created_at: new Date(),
    updated_at: new Date()
  };
  
  await insertOne(statusCollection, newStatus);
  return newStatus;
}

/**
 * Get verification status for a candidate
 * @param {string} candidateId - Candidate ID
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object|null>} Verification status or null
 */
export async function getVerificationStatus(candidateId, organizationId = 'superadmin') {
  const statusCollection = await getCandidateVerificationStatusCollection(organizationId);
  return await findOne(statusCollection, { userid: candidateId });
}

/**
 * Update verification status when user applies for verification
 * Sets the selected verification types to 1 (applied)
 * @param {string} candidateId - Candidate ID
 * @param {Array<string>} selectedItems - Array of selected verification types ['education', 'experience']
 * @param {boolean} includePVC - Whether PVC is included
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Updated status
 */
export async function setAppliedStatus(candidateId, selectedItems = [], includePVC = false, organizationId = 'superadmin') {
  const status = await getOrCreateVerificationStatus(candidateId, organizationId);
  const statusCollection = await getCandidateVerificationStatusCollection(organizationId);
  
  const updates = {
    updated_at: new Date()
  };
  
  // Set education status if selected
  if (selectedItems.includes('education')) {
    updates.education = 1;
  }
  
  // Set experience status if selected
  if (selectedItems.includes('experience')) {
    updates.experience = 1;
  }
  
  // Set PVC status if selected
  if (includePVC) {
    updates.pvc = 1;
  }
  
  // Set verification_status to 1 (user has applied)
  updates.verification_status = 1;
  
  await updateOne(
    statusCollection,
    { userid: candidateId },
    updates
  );
  
  return { ...status, ...updates };
}

/**
 * Update verification status when superadmin verifies
 * Sets user's applied status to 0 and verified status to 1
 * @param {string} candidateId - Candidate ID
 * @param {Object} verificationData - Verification data { education_verify, experience_verify, pvc_verify }
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Updated status
 */
export async function setVerifiedStatus(candidateId, verificationData = {}, organizationId = 'superadmin') {
  const status = await getOrCreateVerificationStatus(candidateId, organizationId);
  const statusCollection = await getCandidateVerificationStatusCollection(organizationId);
  
  const updates = {
    updated_at: new Date()
  };
  
  // Set verified flags if provided
  if (verificationData.education_verify !== undefined) {
    updates.education_verify = verificationData.education_verify ? 1 : 0;
    // Set user's education to 0 (so they can apply for reverification)
    if (verificationData.education_verify) {
      updates.education = 0;
    }
  }
  
  if (verificationData.experience_verify !== undefined) {
    updates.experience_verify = verificationData.experience_verify ? 1 : 0;
    // Set user's experience to 0 (so they can apply for reverification)
    if (verificationData.experience_verify) {
      updates.experience = 0;
    }
  }
  
  if (verificationData.pvc_verify !== undefined) {
    updates.pvc_verify = verificationData.pvc_verify ? 1 : 0;
    // Set user's pvc to 0 (so they can apply for reverification)
    if (verificationData.pvc_verify) {
      updates.pvc = 0;
    }
  }
  
  // Check if all verifications are complete
  // Get current status after updates
  const currentStatus = { ...status, ...updates };
  
  // Check which items were selected (if education/experience/pvc was ever 1, it means it was selected)
  const hadEducation = status.education === 1 || updates.education_verify !== undefined;
  const hadExperience = status.experience === 1 || updates.experience_verify !== undefined;
  const hadPVC = status.pvc === 1 || updates.pvc_verify !== undefined;
  
  // All verified if:
  // - Education: either never selected OR verified
  // - Experience: either never selected OR verified  
  // - PVC: either never selected OR verified
  const allVerified = 
    (!hadEducation || currentStatus.education_verify === 1) &&
    (!hadExperience || currentStatus.experience_verify === 1) &&
    (!hadPVC || currentStatus.pvc_verify === 1);
  
  if (allVerified && (hadEducation || hadExperience || hadPVC)) {
    updates.fullyverify_status = 1;
    updates.verification_status = 1; // Fully verified
    // Reset reverification status once fully verified
    updates.reverification_status = 0;
  }
  
  await updateOne(
    statusCollection,
    { userid: candidateId },
    updates
  );
  
  return { ...status, ...updates };
}

/**
 * Set reverification status when user applies for reverification
 * @param {string} candidateId - Candidate ID
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Updated status
 */
export async function setReverificationStatus(candidateId, organizationId = 'superadmin') {
  const status = await getOrCreateVerificationStatus(candidateId, organizationId);
  const statusCollection = await getCandidateVerificationStatusCollection(organizationId);
  
  const updates = {
    reverification_status: 1,
    fullyverify_status: 0, // Reset fully verified status
    updated_at: new Date()
  };
  
  await updateOne(
    statusCollection,
    { userid: candidateId },
    updates
  );
  
  return { ...status, ...updates };
}

