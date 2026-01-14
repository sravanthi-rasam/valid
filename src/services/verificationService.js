import { v4 as uuidv4 } from 'uuid';
import {
  getCandidatesCollection,
  getVerificationsCollection,
  getVerificationIdentificationDetailsCollection,
  getVerificationPersonalDetailsCollection,
  getVerificationEducationCollection,
  getVerificationExperienceCollection,
  getVerificationEmergencyContactsCollection,
  getVerificationCriminalCollection
} from '../db/index.js';
import { getVerificationDocumentsCollectionMongo, getVerificationIdentificationDetailsCollectionMongo } from '../db/mongodb.js';
import { find, findOne, insertOne, updateOne, deleteOne } from '../db/mysql.js';

// Helper to generate human-readable candidate and verification codes
async function generateCandidateCode(candidatesCollection) {
  const connection = await candidatesCollection.pool.getConnection();
  try {
    try {
      const [rows] = await connection.execute(
        'SELECT candidate_code FROM candidates WHERE candidate_code IS NOT NULL ORDER BY candidate_code DESC LIMIT 1'
      );
      if (!rows.length || !rows[0].candidate_code) {
        return 'CAN001';
      }
      const last = rows[0].candidate_code; // e.g. CAN005
      const num = parseInt(last.replace(/^CAN/, ''), 10) || 0;
      const next = num + 1;
      return `CAN${next.toString().padStart(3, '0')}`;
    } catch (error) {
      // Self-heal if candidate_code column does not exist yet
      if (error.code === 'ER_BAD_FIELD_ERROR') {
        await connection.execute(
          'ALTER TABLE candidates ADD COLUMN candidate_code VARCHAR(20) UNIQUE'
        ).catch((alterErr) => {
          // Ignore duplicate column errors if another process already added it
          if (alterErr.code !== 'ER_DUP_FIELDNAME') {
            throw alterErr;
          }
        });
        // Retry once after adding the column
        const [rows] = await connection.execute(
          'SELECT candidate_code FROM candidates WHERE candidate_code IS NOT NULL ORDER BY candidate_code DESC LIMIT 1'
        );
        if (!rows.length || !rows[0].candidate_code) {
          return 'CAN001';
        }
        const last = rows[0].candidate_code;
        const num = parseInt(last.replace(/^CAN/, ''), 10) || 0;
        const next = num + 1;
        return `CAN${next.toString().padStart(3, '0')}`;
      }
      throw error;
    }
  } finally {
    connection.release();
  }
}

async function generateVerificationCode(verificationsCollection) {
  const connection = await verificationsCollection.pool.getConnection();
  try {
    try {
      const [rows] = await connection.execute(
        'SELECT verification_code FROM verifications WHERE verification_code IS NOT NULL ORDER BY verification_code DESC LIMIT 1'
      );
      if (!rows.length || !rows[0].verification_code) {
        return 'VER001';
      }
      const last = rows[0].verification_code; // e.g. VER010
      const num = parseInt(last.replace(/^VER/, ''), 10) || 0;
      const next = num + 1;
      return `VER${next.toString().padStart(3, '0')}`;
    } catch (error) {
      // Self-heal if verification_code column does not exist yet
      if (error.code === 'ER_BAD_FIELD_ERROR') {
        await connection.execute(
          'ALTER TABLE verifications ADD COLUMN verification_code VARCHAR(20) UNIQUE'
        ).catch((alterErr) => {
          // Ignore duplicate column errors if another process already added it
          if (alterErr.code !== 'ER_DUP_FIELDNAME') {
            throw alterErr;
          }
        });
        // Retry once after adding the column
        const [rows] = await connection.execute(
          'SELECT verification_code FROM verifications WHERE verification_code IS NOT NULL ORDER BY verification_code DESC LIMIT 1'
        );
        if (!rows.length || !rows[0].verification_code) {
          return 'VER001';
        }
        const last = rows[0].verification_code;
        const num = parseInt(last.replace(/^VER/, ''), 10) || 0;
        const next = num + 1;
        return `VER${next.toString().padStart(3, '0')}`;
      }
      throw error;
    }
  } finally {
    connection.release();
  }
}

/**
 * Get all verifications with candidate details
 * 
 * IMPORTANT:
 * - This MUST return an entry for EVERY candidate in superadmin_ap,
 *   even if they have not submitted any documents yet.
 * - When no verification record exists yet, we treat the status as 'not_submitted'.
 */
export async function getAllVerifications(organizationId) {
  const verificationsCollection = await getVerificationsCollection(organizationId);
  const candidatesCollection = await getCandidatesCollection(organizationId);
  
  // Get all active candidates for this organization
  const candidates = await find(candidatesCollection, {});
  
  const results = [];
  
  for (const candidate of candidates) {
    // Ensure candidate_code exists
    if (!candidate.candidate_code) {
      const newCandidateCode = await generateCandidateCode(candidatesCollection);
      await updateOne(
        candidatesCollection,
        { id: candidate.id },
        { candidate_code: newCandidateCode, updated_at: new Date() }
      );
      candidate.candidate_code = newCandidateCode;
    }

    // Try to find an existing verification for this candidate
    let verification = await findOne(verificationsCollection, { candidate_id: candidate.id });

    // If no verification exists yet, create a default one with status 'not_submitted'
    if (!verification) {
      verification = await createOrGetVerification(organizationId, candidate.id);
    }

    // Ensure verification_code exists for existing rows
    if (!verification.verification_code) {
      const newVerificationCode = await generateVerificationCode(verificationsCollection);
      await updateOne(
        verificationsCollection,
        { id: verification.id },
        { verification_code: newVerificationCode, updated_at: new Date() }
      );
      verification.verification_code = newVerificationCode;
    }

    const documentsCount = verification?.id
      ? await getDocumentsCount(organizationId, verification.id)
      : 0;

    results.push({
      id: verification.id,
      verificationCode: verification.verification_code || null,
      candidateId: candidate.id,
      candidateCode: candidate.candidate_code || null,
      candidateName: candidate?.name || '',
      email: candidate?.email || '',
      mobile: candidate?.mobile || candidate?.phone_number || '',
      digitalCv: candidate?.digital_cv || '',
      // Use candidate.verification_status as the single source of truth; default to 'not_submitted'
      verificationStatus: candidate?.verification_status || 'not_submitted',
      assignedTo: verification.assigned_to,
      assignedAt: verification.assigned_at,
      submittedAt: verification.submitted_at,
      verifiedAt: verification.verified_at,
      documentsCount,
      createdAt: verification.created_at,
      updatedAt: verification.updated_at,
    });
  }
  
  return results;
}

/**
 * Get verification by ID with full details
 */
export async function getVerificationById(organizationId, verificationId) {
  const verificationsCollection = await getVerificationsCollection(organizationId);
  const candidatesCollection = await getCandidatesCollection(organizationId);
  
  const verification = await findOne(verificationsCollection, { id: verificationId });
  if (!verification) {
    throw new Error('Verification not found');
  }
  
  const candidate = await findOne(candidatesCollection, { id: verification.candidate_id });
  
  // Get all related data
  const documents = await getVerificationDocuments(organizationId, verificationId);
  const identificationDetails = await getVerificationIdentificationDetails(organizationId, verificationId);
  const personalDetails = await getVerificationPersonalDetails(organizationId, verificationId);
  const education = await getVerificationEducation(organizationId, verificationId);
  const experience = await getVerificationExperience(organizationId, verificationId);
  const emergencyContacts = await getVerificationEmergencyContacts(organizationId, verificationId);
  const criminal = await getVerificationCriminal(organizationId, verificationId);
  
  return {
    verification: {
      id: verification.id,
      candidateId: verification.candidate_id,
      verificationStatus: verification.verification_status,
      assignedTo: verification.assigned_to,
      assignedAt: verification.assigned_at,
      submittedAt: verification.submitted_at,
      verifiedAt: verification.verified_at,
      verificationNotes: verification.verification_notes,
      isReverification: verification.is_reverification,
      reverificationReason: verification.reverification_reason,
      createdAt: verification.created_at,
      updatedAt: verification.updated_at
    },
    candidate: {
      id: candidate?.id,
      name: candidate?.name,
      email: candidate?.email,
      mobile: candidate?.mobile || candidate?.phone_number,
      digitalCv: candidate?.digital_cv,
      status: candidate?.status,
      verificationStatus: candidate?.verification_status
    },
    documents,
    identificationDetails,
    personalDetails,
    education,
    experience,
    emergencyContacts,
    criminal
  };
}

/**
 * Create or get verification for a candidate
 */
export async function createOrGetVerification(organizationId, candidateId) {
  const verificationsCollection = await getVerificationsCollection(organizationId);
  
  // Check if verification already exists
  let verification = await findOne(verificationsCollection, { candidate_id: candidateId });
  
  if (!verification) {
    // Create new verification
    const verificationId = uuidv4();
    const verificationCode = await generateVerificationCode(verificationsCollection);
    verification = {
      id: verificationId,
      verification_code: verificationCode,
      candidate_id: candidateId,
      assigned_to: null,
      assigned_at: null,
      submitted_at: null,
      verified_at: null,
      verification_notes: null,
      is_reverification: false,
      reverification_reason: null,
      created_at: new Date(),
      updated_at: new Date()
    };
    
    await insertOne(verificationsCollection, verification);
    
    // Update candidate verification status
    const candidatesCollection = await getCandidatesCollection(organizationId);
    await updateOne(
      candidatesCollection,
      { id: candidateId },
      {
        verification_status: 'not_submitted',
        updated_at: new Date()
      }
    );
  }
  
  return verification;
}

/**
 * Assign verification to a user
 */
export async function assignVerification(organizationId, verificationId, assignedToUserId) {
  const verificationsCollection = await getVerificationsCollection(organizationId);
  
  await updateOne(
    verificationsCollection,
    { id: verificationId },
    {
      assigned_to: assignedToUserId,
      assigned_at: new Date(),
      updated_at: new Date()
    }
  );
  
  return { message: 'Verification assigned successfully' };
}

/**
 * Update verification status
 */
export async function updateVerificationStatus(organizationId, verificationId, status, isReverification = false, reverificationReason = null) {
  const verificationsCollection = await getVerificationsCollection(organizationId);
  const verification = await findOne(verificationsCollection, { id: verificationId });
  
  if (!verification) {
    throw new Error('Verification not found');
  }
  
  const updateData = {
    // Keep verification metadata in this table; status is now driven primarily from candidates table
    updated_at: new Date()
  };
  
  if (status === 'verified') {
    updateData.verified_at = new Date();
  }
  
  if (isReverification) {
    updateData.is_reverification = true;
    updateData.reverification_reason = reverificationReason;
  }
  
  await updateOne(verificationsCollection, { id: verificationId }, updateData);
  
  // Update candidate verification status
  const candidatesCollection = await getCandidatesCollection(organizationId);
  await updateOne(
    candidatesCollection,
    { id: verification.candidate_id },
    {
      verification_status: status,
      updated_at: new Date()
    }
  );
  
  // If status is 'verified', update verification status flags
  // Get current verification status to see which categories user applied for
  if (status === 'verified') {
    try {
      const { getVerificationStatus } = await import('./candidateVerificationStatusService.js');
      const currentStatus = await getVerificationStatus(verification.candidate_id, organizationId);
      
      // Determine which categories to verify based on what user applied for
      const verificationData = {};
      if (currentStatus?.education === 1) {
        verificationData.education_verify = true;
      }
      if (currentStatus?.experience === 1) {
        verificationData.experience_verify = true;
      }
      if (currentStatus?.pvc === 1) {
        verificationData.pvc_verify = true;
      }
      
      // Update verification status flags
      if (Object.keys(verificationData).length > 0) {
        await setVerifiedStatus(verification.candidate_id, verificationData, organizationId);
      }
    } catch (error) {
      console.error('Warning: Could not update verification status flags:', error.message);
    }
  }
  
  return { message: 'Verification status updated successfully' };
}

/**
 * Get verification documents (from MongoDB)
 */
export async function getVerificationDocuments(organizationId, verificationId) {
  try {
    const documentsCollection = await getVerificationDocumentsCollectionMongo(organizationId);
    const documents = await documentsCollection.find({ verificationId: verificationId }).toArray();
    
    return documents.map(doc => ({
      id: doc.id || doc._id?.toString(),
      verificationId: doc.verificationId,
      candidateId: doc.candidateId,
      documentCategory: doc.documentCategory,
      documentType: doc.documentType,
      fileName: doc.fileName,
      filePath: doc.filePath,
      fileSize: doc.fileSize,
      mimeType: doc.mimeType,
      uploadedBy: doc.uploadedBy,
      uploadedByUserId: doc.uploadedByUserId,
      uploadedAt: doc.uploadedAt,
      status: doc.status,
      verificationNotes: doc.verificationNotes,
      verifiedBy: doc.verifiedBy,
      verifiedAt: doc.verifiedAt,
      rejectionReason: doc.rejectionReason,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt
    }));
  } catch (error) {
    // If MongoDB is not connected, return empty array
    if (error.message && error.message.includes('MongoDB client not connected')) {
      console.warn('⚠️  MongoDB not connected, returning empty documents array');
      return [];
    }
    throw error;
  }
}

/**
 * Add verification document (to MongoDB)
 */
export async function addVerificationDocument(organizationId, verificationId, documentData) {
  try {
    const documentsCollection = await getVerificationDocumentsCollectionMongo(organizationId);
    
    const documentId = uuidv4();
    const document = {
      id: documentId,
      verificationId: verificationId,
      candidateId: documentData.candidateId,
      documentCategory: documentData.documentCategory,
      documentType: documentData.documentType,
      fileName: documentData.fileName,
      filePath: documentData.filePath,
      fileSize: documentData.fileSize || null,
      mimeType: documentData.mimeType || null,
      uploadedBy: documentData.uploadedBy,
      uploadedByUserId: documentData.uploadedByUserId || null,
      uploadedAt: new Date(),
      status: 'pending',
      verificationNotes: null,
      verifiedBy: null,
      verifiedAt: null,
      rejectionReason: null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    await documentsCollection.insertOne(document);
    
    return { id: documentId, ...document };
  } catch (error) {
    // If MongoDB is not connected, throw a more helpful error
    if (error.message && error.message.includes('MongoDB client not connected')) {
      throw new Error('MongoDB is not connected. Please check your MONGODB_URI in .env file and ensure MongoDB is running.');
    }
    throw error;
  }
}

/**
 * Get documents count
 */
async function getDocumentsCount(organizationId, verificationId) {
  try {
    const documentsCollection = await getVerificationDocumentsCollectionMongo(organizationId);
    const count = await documentsCollection.countDocuments({ verificationId: verificationId });
    return count;
  } catch (error) {
    // If MongoDB is not connected, return 0
    if (error.message && error.message.includes('MongoDB client not connected')) {
      console.warn('⚠️  MongoDB not connected, returning 0 documents count');
      return 0;
    }
    throw error;
  }
}

/**
 * Update document status (verified/rejected)
 */
export async function updateDocumentStatus(organizationId, documentId, status, notes) {
  try {
    const documentsCollection = await getVerificationDocumentsCollectionMongo(organizationId);
    
    const updateData = {
      status: status,
      verificationNotes: notes || null,
      verifiedAt: status === 'verified' ? new Date() : null,
      rejectionReason: status === 'rejected' ? notes : null,
      updatedAt: new Date()
    };
    
    const result = await documentsCollection.updateOne(
      { id: documentId },
      { $set: updateData }
    );
    
    if (result.matchedCount === 0) {
      throw new Error('Document not found');
    }
    
    return { message: 'Document status updated successfully' };
  } catch (error) {
    // If MongoDB is not connected, throw a more helpful error
    if (error.message && error.message.includes('MongoDB client not connected')) {
      throw new Error('MongoDB is not connected. Please check your MONGODB_URI in .env file and ensure MongoDB is running.');
    }
    throw error;
  }
}

/**
 * Get verification identification details (from both MySQL and MongoDB)
 */
export async function getVerificationIdentificationDetails(organizationId, verificationId) {
  const detailsCollection = await getVerificationIdentificationDetailsCollection(organizationId);
  const details = await find(detailsCollection, { verification_id: verificationId });
  
  const mysqlDetails = details.map(detail => ({
    id: detail.id,
    verificationId: detail.verification_id,
    candidateId: detail.candidate_id,
    identificationType: detail.identification_type,
    documentNumber: detail.document_number,
    fullName: detail.full_name,
    dateOfBirth: detail.date_of_birth,
    fatherName: detail.father_name,
    address: detail.address,
    photoUrl: detail.photo_url,
    verificationText: detail.verification_text,
    verifiedBy: detail.verified_by,
    verifiedAt: detail.verified_at,
    isVerified: detail.is_verified,
    createdAt: detail.created_at,
    updatedAt: detail.updated_at
  }));

  // Also check MongoDB for Aadhaar data (which may have large photo)
  try {
    const mongoCollection = await getVerificationIdentificationDetailsCollectionMongo(organizationId);
    const mongoDetails = await mongoCollection.find({ verification_id: verificationId }).toArray();
    
    const mongoDetailsMapped = mongoDetails.map(detail => ({
      id: detail.id || detail._id?.toString(),
      verificationId: detail.verification_id,
      candidateId: detail.candidate_id,
      identificationType: detail.identification_type,
      documentNumber: detail.document_number,
      fullName: detail.full_name,
      dateOfBirth: detail.date_of_birth,
      fatherName: detail.father_name,
      address: detail.address,
      photoUrl: detail.photo_url || (detail.photo_base64 ? `data:image/jpeg;base64,${detail.photo_base64}` : null),
      verificationText: detail.verification_text,
      verifiedBy: detail.verified_by,
      verifiedAt: detail.verified_at,
      isVerified: detail.is_verified,
      createdAt: detail.created_at,
      updatedAt: detail.updated_at
    }));

    // Merge: MongoDB takes precedence for Aadhaar (if exists in both)
    const merged = [...mysqlDetails];
    mongoDetailsMapped.forEach(mongoDetail => {
      const existingIndex = merged.findIndex(d => 
        d.identificationType === mongoDetail.identificationType
      );
      if (existingIndex >= 0) {
        merged[existingIndex] = mongoDetail; // Replace with MongoDB version
      } else {
        merged.push(mongoDetail); // Add new MongoDB detail
      }
    });

    return merged;
  } catch (error) {
    // If MongoDB is not connected, return MySQL details only
    if (error.message && error.message.includes('MongoDB client not connected')) {
      console.warn('⚠️  MongoDB not connected, returning MySQL identification details only');
      return mysqlDetails;
    }
    throw error;
  }
}

/**
 * Add or update verification identification details
 */
/**
 * Upsert verification identification details in MongoDB (for Aadhaar with large photo data)
 */
export async function upsertVerificationIdentificationDetailsMongo(organizationId, verificationId, candidateId, detailsData) {
  try {
    const collection = await getVerificationIdentificationDetailsCollectionMongo(organizationId);
    
    // Check if exists
    const existing = await collection.findOne({
      verification_id: verificationId,
      identification_type: detailsData.identificationType
    });
    
    const document = {
      verification_id: verificationId,
      candidate_id: candidateId,
      identification_type: detailsData.identificationType,
      document_number: detailsData.documentNumber,
      full_name: detailsData.fullName,
      date_of_birth: detailsData.dateOfBirth,
      father_name: detailsData.fatherName,
      address: detailsData.address,
      photo_base64: detailsData.photoUrl ? detailsData.photoUrl.replace(/^data:image\/[^;]+;base64,/, '') : null, // Store only base64 string
      photo_url: detailsData.photoUrl, // Store full data URL for easy access
      verification_text: detailsData.verificationText,
      verified_by: detailsData.verifiedBy || null,
      verified_at: detailsData.verifiedAt ? new Date(detailsData.verifiedAt) : null,
      is_verified: detailsData.isVerified || false,
      updated_at: new Date()
    };
    
    if (existing) {
      await collection.updateOne(
        { _id: existing._id },
        { $set: document }
      );
      return { id: existing._id.toString() };
    } else {
      const detailId = uuidv4();
      const result = await collection.insertOne({
        id: detailId,
        ...document,
        created_at: new Date()
      });
      return { id: result.insertedId.toString() };
    }
  } catch (error) {
    console.error('Error storing identification details in MongoDB:', error);
    throw error;
  }
}

export async function upsertVerificationIdentificationDetails(organizationId, verificationId, candidateId, detailsData) {
  const detailsCollection = await getVerificationIdentificationDetailsCollection(organizationId);
  
  // Check if exists
  const existing = await findOne(detailsCollection, {
    verification_id: verificationId,
    identification_type: detailsData.identificationType
  });
  
  if (existing) {
    await updateOne(
      detailsCollection,
      { id: existing.id },
      {
        document_number: detailsData.documentNumber,
        full_name: detailsData.fullName,
        date_of_birth: detailsData.dateOfBirth,
        father_name: detailsData.fatherName,
        address: detailsData.address,
        photo_url: detailsData.photoUrl,
        verification_text: detailsData.verificationText,
        verified_by: detailsData.verifiedBy,
        verified_at: detailsData.verifiedAt ? new Date(detailsData.verifiedAt) : null,
        is_verified: detailsData.isVerified || false,
        updated_at: new Date()
      }
    );
    return { id: existing.id };
  } else {
    const detailId = uuidv4();
    await insertOne(detailsCollection, {
      id: detailId,
      verification_id: verificationId,
      candidate_id: candidateId,
      identification_type: detailsData.identificationType,
      document_number: detailsData.documentNumber,
      full_name: detailsData.fullName,
      date_of_birth: detailsData.dateOfBirth,
      father_name: detailsData.fatherName,
      address: detailsData.address,
      photo_url: detailsData.photoUrl,
      verification_text: detailsData.verificationText,
      verified_by: detailsData.verifiedBy || null,
      verified_at: detailsData.verifiedAt ? new Date(detailsData.verifiedAt) : null,
      is_verified: detailsData.isVerified || false,
      created_at: new Date(),
      updated_at: new Date()
    });
    return { id: detailId };
  }
}

/**
 * Get verification personal details
 */
export async function getVerificationPersonalDetails(organizationId, verificationId) {
  const detailsCollection = await getVerificationPersonalDetailsCollection(organizationId);
  const details = await find(detailsCollection, { verification_id: verificationId });
  
  return details.map(detail => ({
    id: detail.id,
    verificationId: detail.verification_id,
    candidateId: detail.candidate_id,
    personalDetailsJson: detail.personal_details_json,
    verificationText: detail.verification_text,
    verifiedBy: detail.verified_by,
    verifiedAt: detail.verified_at,
    isVerified: detail.is_verified,
    createdAt: detail.created_at,
    updatedAt: detail.updated_at
  }));
}

/**
 * Add or update verification personal details
 */
export async function upsertVerificationPersonalDetails(organizationId, verificationId, candidateId, detailsData) {
  const detailsCollection = await getVerificationPersonalDetailsCollection(organizationId);
  
  const existing = await findOne(detailsCollection, { verification_id: verificationId });
  
  if (existing) {
    await updateOne(
      detailsCollection,
      { id: existing.id },
      {
        personal_details_json: JSON.stringify(detailsData.personalDetailsJson),
        verification_text: detailsData.verificationText,
        verified_by: detailsData.verifiedBy,
        verified_at: detailsData.verifiedAt ? new Date(detailsData.verifiedAt) : null,
        is_verified: detailsData.isVerified || false,
        updated_at: new Date()
      }
    );
    return { id: existing.id };
  } else {
    const detailId = uuidv4();
    await insertOne(detailsCollection, {
      id: detailId,
      verification_id: verificationId,
      candidate_id: candidateId,
      personal_details_json: JSON.stringify(detailsData.personalDetailsJson),
      verification_text: detailsData.verificationText,
      verified_by: detailsData.verifiedBy || null,
      verified_at: detailsData.verifiedAt ? new Date(detailsData.verifiedAt) : null,
      is_verified: detailsData.isVerified || false,
      created_at: new Date(),
      updated_at: new Date()
    });
    return { id: detailId };
  }
}

/**
 * Get verification education
 */
export async function getVerificationEducation(organizationId, verificationId) {
  const educationCollection = await getVerificationEducationCollection(organizationId);
  const education = await find(educationCollection, { verification_id: verificationId });
  
  return education.map(edu => ({
    id: edu.id,
    verificationId: edu.verification_id,
    candidateId: edu.candidate_id,
    educationType: edu.education_type,
    institutionName: edu.institution_name,
    courseName: edu.course_name,
    yearOfPassing: edu.year_of_passing,
    percentageMarks: edu.percentage_marks,
    documentUrl: edu.document_url,
    verificationText: edu.verification_text,
    verifiedBy: edu.verified_by,
    verifiedAt: edu.verified_at,
    isVerified: edu.is_verified,
    createdAt: edu.created_at,
    updatedAt: edu.updated_at
  }));
}

/**
 * Add verification education
 */
export async function addVerificationEducation(organizationId, verificationId, candidateId, educationData) {
  const educationCollection = await getVerificationEducationCollection(organizationId);
  
  const educationId = uuidv4();
  await insertOne(educationCollection, {
    id: educationId,
    verification_id: verificationId,
    candidate_id: candidateId,
    education_type: educationData.educationType,
    institution_name: educationData.institutionName,
    course_name: educationData.courseName,
    year_of_passing: educationData.yearOfPassing,
    percentage_marks: educationData.percentageMarks,
    document_url: educationData.documentUrl,
    verification_text: educationData.verificationText,
    verified_by: educationData.verifiedBy || null,
    verified_at: educationData.verifiedAt ? new Date(educationData.verifiedAt) : null,
    is_verified: educationData.isVerified || false,
    created_at: new Date(),
    updated_at: new Date()
  });
  
  return { id: educationId };
}

/**
 * Get verification experience
 */
export async function getVerificationExperience(organizationId, verificationId) {
  const experienceCollection = await getVerificationExperienceCollection(organizationId);
  const experience = await find(experienceCollection, { verification_id: verificationId });
  
  return experience.map(exp => ({
    id: exp.id,
    verificationId: exp.verification_id,
    candidateId: exp.candidate_id,
    experienceType: exp.experience_type,
    companyName: exp.company_name,
    jobTitle: exp.job_title,
    startDate: exp.start_date,
    endDate: exp.end_date,
    salary: exp.salary,
    documentUrl: exp.document_url,
    verificationText: exp.verification_text,
    verifiedBy: exp.verified_by,
    verifiedAt: exp.verified_at,
    isVerified: exp.is_verified,
    createdAt: exp.created_at,
    updatedAt: exp.updated_at
  }));
}

/**
 * Add verification experience
 */
export async function addVerificationExperience(organizationId, verificationId, candidateId, experienceData) {
  const experienceCollection = await getVerificationExperienceCollection(organizationId);
  
  const experienceId = uuidv4();
  await insertOne(experienceCollection, {
    id: experienceId,
    verification_id: verificationId,
    candidate_id: candidateId,
    experience_type: experienceData.experienceType,
    company_name: experienceData.companyName,
    job_title: experienceData.jobTitle,
    start_date: experienceData.startDate,
    end_date: experienceData.endDate,
    salary: experienceData.salary,
    document_url: experienceData.documentUrl,
    verification_text: experienceData.verificationText,
    verified_by: experienceData.verifiedBy || null,
    verified_at: experienceData.verifiedAt ? new Date(experienceData.verifiedAt) : null,
    is_verified: experienceData.isVerified || false,
    created_at: new Date(),
    updated_at: new Date()
  });
  
  return { id: experienceId };
}

/**
 * Get verification emergency contacts
 */
export async function getVerificationEmergencyContacts(organizationId, verificationId) {
  const contactsCollection = await getVerificationEmergencyContactsCollection(organizationId);
  const contacts = await find(contactsCollection, { verification_id: verificationId });
  
  return contacts.map(contact => ({
    id: contact.id,
    verificationId: contact.verification_id,
    candidateId: contact.candidate_id,
    contactName: contact.contact_name,
    relationship: contact.relationship,
    phoneNumber: contact.phone_number,
    email: contact.email,
    address: contact.address,
    documentUrl: contact.document_url,
    verificationText: contact.verification_text,
    verifiedBy: contact.verified_by,
    verifiedAt: contact.verified_at,
    isVerified: contact.is_verified,
    createdAt: contact.created_at,
    updatedAt: contact.updated_at
  }));
}

/**
 * Add verification emergency contact
 */
export async function addVerificationEmergencyContact(organizationId, verificationId, candidateId, contactData) {
  const contactsCollection = await getVerificationEmergencyContactsCollection(organizationId);
  
  const contactId = uuidv4();
  await insertOne(contactsCollection, {
    id: contactId,
    verification_id: verificationId,
    candidate_id: candidateId,
    contact_name: contactData.contactName,
    relationship: contactData.relationship,
    phone_number: contactData.phoneNumber,
    email: contactData.email,
    address: contactData.address,
    document_url: contactData.documentUrl,
    verification_text: contactData.verificationText,
    verified_by: contactData.verifiedBy || null,
    verified_at: contactData.verifiedAt ? new Date(contactData.verifiedAt) : null,
    is_verified: contactData.isVerified || false,
    created_at: new Date(),
    updated_at: new Date()
  });
  
  return { id: contactId };
}

/**
 * Get verification criminal
 */
export async function getVerificationCriminal(organizationId, verificationId) {
  const criminalCollection = await getVerificationCriminalCollection(organizationId);
  const criminal = await findOne(criminalCollection, { verification_id: verificationId });
  
  if (!criminal) return null;
  
  return {
    id: criminal.id,
    verificationId: criminal.verification_id,
    candidateId: criminal.candidate_id,
    verificationType: criminal.verification_type,
    policeStation: criminal.police_station,
    verificationNumber: criminal.verification_number,
    verificationDate: criminal.verification_date,
    status: criminal.status,
    documentUrl: criminal.document_url,
    verificationText: criminal.verification_text,
    verifiedBy: criminal.verified_by,
    verifiedAt: criminal.verified_at,
    isVerified: criminal.is_verified,
    createdAt: criminal.created_at,
    updatedAt: criminal.updated_at
  };
}

/**
 * Add or update verification criminal
 */
export async function upsertVerificationCriminal(organizationId, verificationId, candidateId, criminalData) {
  const criminalCollection = await getVerificationCriminalCollection(organizationId);
  
  const existing = await findOne(criminalCollection, { verification_id: verificationId });
  
  if (existing) {
    await updateOne(
      criminalCollection,
      { id: existing.id },
      {
        verification_type: criminalData.verificationType,
        police_station: criminalData.policeStation,
        verification_number: criminalData.verificationNumber,
        verification_date: criminalData.verificationDate,
        status: criminalData.status,
        document_url: criminalData.documentUrl,
        verification_text: criminalData.verificationText,
        verified_by: criminalData.verifiedBy,
        verified_at: criminalData.verifiedAt ? new Date(criminalData.verifiedAt) : null,
        is_verified: criminalData.isVerified || false,
        updated_at: new Date()
      }
    );
    return { id: existing.id };
  } else {
    const criminalId = uuidv4();
    await insertOne(criminalCollection, {
      id: criminalId,
      verification_id: verificationId,
      candidate_id: candidateId,
      verification_type: criminalData.verificationType,
      police_station: criminalData.policeStation,
      verification_number: criminalData.verificationNumber,
      verification_date: criminalData.verificationDate,
      status: criminalData.status || 'pending',
      document_url: criminalData.documentUrl,
      verification_text: criminalData.verificationText,
      verified_by: criminalData.verifiedBy || null,
      verified_at: criminalData.verifiedAt ? new Date(criminalData.verifiedAt) : null,
      is_verified: criminalData.isVerified || false,
      created_at: new Date(),
      updated_at: new Date()
    });
    return { id: criminalId };
  }
}

