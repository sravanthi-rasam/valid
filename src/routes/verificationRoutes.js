import express from 'express';
import { body, validationResult } from 'express-validator';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getAllVerifications,
  getVerificationById,
  createOrGetVerification,
  assignVerification,
  updateVerificationStatus,
  addVerificationDocument,
  getVerificationDocuments,
  getVerificationIdentificationDetails,
  getVerificationPersonalDetails,
  getVerificationEmergencyContacts,
  upsertVerificationIdentificationDetails,
  upsertVerificationPersonalDetails,
  addVerificationEducation,
  addVerificationExperience,
  addVerificationEmergencyContact,
  upsertVerificationCriminal,
  updateDocumentStatus
} from '../services/verificationService.js';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { getCandidatesCollection } from '../db/index.js';
import { updateOne } from '../db/mysql.js';
import { getCandidateServicePayments } from '../services/candidatePaymentService.js';
import { CandidatePayment } from '../models/CandidatePayment.js';
import { CandidatePaymentMapping } from '../models/CandidatePaymentMapping.js';
import { getVerificationStatus } from '../services/candidateVerificationStatusService.js';
const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const verificationUploadsRoot = path.join(__dirname, '../../uploads/verification-documents');
if (!fs.existsSync(verificationUploadsRoot)) {
  fs.mkdirSync(verificationUploadsRoot, { recursive: true });
}
const verificationStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userType = req.user?.userType || req.user?.user_type;
    let candidateId = req.user?.id || 'unknown';
    if (userType !== 'CANDIDATE' && req.body?.candidateId) {
      candidateId = req.body.candidateId;
    }
    const candidateDir = path.join(verificationUploadsRoot, candidateId);
    if (!fs.existsSync(candidateDir)) {
      fs.mkdirSync(candidateDir, { recursive: true });
    }
    cb(null, candidateDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9-_]/g, '');
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `${baseName || 'doc'}-${uniqueSuffix}${ext}`);
  }
});
const verificationFileFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only images and PDF/DOC/DOCX files are allowed'), false);
  }
};
const uploadCandidateVerificationDocument = multer({
  storage: verificationStorage,
  fileFilter: verificationFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024
  }
}).single('file');
router.get(
  '/',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const verifications = await getAllVerifications(organizationId);
      res.json({ verifications });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch verifications' });
    }
  }
);
router.get(
  '/documents',
  authenticateJWT,
  async (req, res) => {
    const userType = req.user?.userType || req.user?.user_type;
    const userTypeUpper = userType ? String(userType).toUpperCase() : '';
    if (userTypeUpper !== 'CANDIDATE') {
      console.log('❌ Access denied for /documents:', {
        userType: req.user?.userType,
        user_type: req.user?.user_type,
        userTypeUpper: userTypeUpper,
        userId: req.user?.id,
        tenantId: req.user?.tenantId,
        email: req.user?.email
      });
      return res.status(403).json({ error: 'Only candidates can view their verification documents' });
    }
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const candidateId = req.user.id;
      const verification = await createOrGetVerification(organizationId, candidateId);
      const documents = await getVerificationDocuments(organizationId, verification.id);
      res.json({ documents });
    } catch (error) {
      console.error('Candidate get documents error:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch documents' });
    }
  }
);
router.get(
  '/my-verification',
  authenticateJWT,
  async (req, res) => {
    const userType = req.user?.userType || req.user?.user_type;
    const userTypeUpper = userType ? String(userType).toUpperCase() : '';
    if (userTypeUpper !== 'CANDIDATE') {
      console.log('❌ Access denied for /my-verification:', {
        userType: req.user?.userType,
        user_type: req.user?.user_type,
        userTypeUpper: userTypeUpper,
        userId: req.user?.id,
        tenantId: req.user?.tenantId,
        email: req.user?.email
      });
      return res.status(403).json({ error: 'Only candidates can access their verification record' });
    }
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const candidateId = req.user.id;
      const verification = await createOrGetVerification(organizationId, candidateId);
      const candidatesCollection = await getCandidatesCollection(organizationId);
      const { findOne } = await import('../db/mysql.js');
      const candidate = await findOne(candidatesCollection, { id: candidateId });
      const { getVerificationStatus } = await import('../services/candidateVerificationStatusService.js');
      const verificationStatus = await getVerificationStatus(candidateId, organizationId);
      let needsVerification = true;
      let appliedForVerification = false;
      if (verificationStatus) {
        const hasAppliedStatus = verificationStatus.education === 1 ||
                                  verificationStatus.experience === 1;
        if (hasAppliedStatus) {
          appliedForVerification = true;
          needsVerification = false;
        }
        else {
          needsVerification = true;
          appliedForVerification = false;
        }
      }
      console.log('✅ Verification record created/retrieved:', {
        verificationId: verification.id,
        candidateId: candidateId,
        verificationStatus: candidate?.verification_status || 'not_submitted',
        appliedForVerification: appliedForVerification,
        needsVerification: needsVerification,
        statusDetails: verificationStatus ? {
          education: verificationStatus.education,
          experience: verificationStatus.experience,
          pvc: verificationStatus.pvc,
          education_verify: verificationStatus.education_verify,
          experience_verify: verificationStatus.experience_verify,
          pvc_verify: verificationStatus.pvc_verify
        } : null
      });
      res.json({
        verificationId: verification.id,
        candidateId: candidateId,
        verificationStatus: candidate?.verification_status || 'not_submitted',
        submittedAt: verification.submitted_at,
        verifiedAt: verification.verified_at,
        appliedForVerification: appliedForVerification,
        needsVerification: needsVerification,
        verificationStatusDetails: verificationStatus ? {
          education: verificationStatus.education,
          experience: verificationStatus.experience,
          pvc: verificationStatus.pvc,
          education_verify: verificationStatus.education_verify,
          experience_verify: verificationStatus.experience_verify,
          pvc_verify: verificationStatus.pvc_verify,
          fullyverify_status: verificationStatus.fullyverify_status,
          reverification_status: verificationStatus.reverification_status
        } : null,
        createdAt: verification.created_at,
        updatedAt: verification.updated_at
      });
    } catch (error) {
      console.error('❌ Get candidate verification error:', error);
      res.status(500).json({ error: error.message || 'Failed to get verification record' });
    }
  }
);
router.get(
  '/my-details',
  authenticateJWT,
  async (req, res) => {
    const userType = req.user?.userType || req.user?.user_type;
    const userTypeUpper = userType ? String(userType).toUpperCase() : '';
    if (userTypeUpper !== 'CANDIDATE') {
      console.log('❌ Access denied for /my-details:', {
        userType: req.user?.userType,
        user_type: req.user?.user_type,
        userTypeUpper: userTypeUpper,
        userId: req.user?.id,
        tenantId: req.user?.tenantId,
        email: req.user?.email
      });
      return res.status(403).json({ error: 'Only candidates can access their verification details' });
    }
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const candidateId = req.user.id;
      const verification = await createOrGetVerification(organizationId, candidateId);
      const identificationDetails = await getVerificationIdentificationDetails(organizationId, verification.id);
      const personalDetails = await getVerificationPersonalDetails(organizationId, verification.id);
      const emergencyContacts = await getVerificationEmergencyContacts(organizationId, verification.id);
      const documents = await getVerificationDocuments(organizationId, verification.id);
      res.json({
        identificationDetails,
        personalDetails,
        emergencyContacts,
        documents
      });
    } catch (error) {
      console.error('Get candidate verification details error:', error);
      res.status(500).json({ error: error.message || 'Failed to get verification details' });
    }
  }
);
router.get(
  '/:verificationId',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const data = await getVerificationById(organizationId, verificationId);
      res.json(data);
    } catch (error) {
      res.status(404).json({ error: error.message || 'Verification not found' });
    }
  }
);
router.post(
  '/candidate/:candidateId',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { candidateId } = req.params;
      const verification = await createOrGetVerification(organizationId, candidateId);
      res.status(201).json({ verification });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to create verification' });
    }
  }
);
router.post(
  '/:verificationId/assign',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('assignedToUserId').notEmpty().withMessage('assignedToUserId is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const { assignedToUserId } = req.body;
      const result = await assignVerification(organizationId, verificationId, assignedToUserId);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to assign verification' });
    }
  }
);
router.put(
  '/:verificationId/status',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('status').notEmpty().withMessage('status is required'),
    body('isReverification').optional().isBoolean(),
    body('reverificationReason').optional().isString()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const { status, isReverification, reverificationReason } = req.body;
      const result = await updateVerificationStatus(
        organizationId,
        verificationId,
        status,
        isReverification || false,
        reverificationReason || null
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to update verification status' });
    }
  }
);
router.post(
  '/:verificationId/documents',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('documentCategory').notEmpty().withMessage('documentCategory is required'),
    body('documentType').notEmpty().withMessage('documentType is required'),
    body('fileName').notEmpty().withMessage('fileName is required'),
    body('filePath').notEmpty().withMessage('filePath is required'),
    body('uploadedBy').notEmpty().withMessage('uploadedBy is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const document = await addVerificationDocument(organizationId, verificationId, req.body);
      res.status(201).json({ document });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to add document' });
    }
  }
);
router.post(
  '/documents',
  authenticateJWT,
  async (req, res) => {
    const userType = req.user?.userType || req.user?.user_type;
    const userTypeUpper = userType ? String(userType).toUpperCase() : '';
    const isCandidate = userTypeUpper === 'CANDIDATE';
    const isSuperAdmin = userTypeUpper === 'SUPERADMIN' || req.user?.tenantId === 'superadmin';
    console.log('[Document Upload Auth Check]', {
      userType: userType,
      userTypeUpper: userTypeUpper,
      tenantId: req.user?.tenantId,
      userId: req.user?.id,
      email: req.user?.email,
      isCandidate: isCandidate,
      isSuperAdmin: isSuperAdmin,
      reqUserKeys: Object.keys(req.user || {})
    });
    if (!isCandidate && !isSuperAdmin) {
      return res.status(403).json({
        error: 'Only candidates and superadmin can upload verification documents',
        debug: {
          receivedUserType: userType,
          tenantId: req.user?.tenantId,
          userId: req.user?.id
        }
      });
    }
    uploadCandidateVerificationDocument(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'File upload failed' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'File is required' });
      }
      try {
        const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
        const candidateId = isCandidate ? req.user.id : (req.body.candidateId || req.user.id);
        if (!candidateId) {
          return res.status(400).json({ error: 'candidateId is required for superadmin uploads' });
        }
        const verification = await createOrGetVerification(organizationId, candidateId);
        const {
          documentCategory,
          documentType
        } = req.body;
        if (!documentCategory || !documentType) {
          return res.status(400).json({ error: 'documentCategory and documentType are required' });
        }
        const projectRoot = path.join(__dirname, '../..');
        let relativePath = path.relative(projectRoot, req.file.path).replace(/\\/g, '/');
        const filePath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
        console.log('[File Upload] Path construction:', {
          filePath: req.file.path,
          projectRoot,
          relativePath,
          finalFilePath: filePath
        });
        const documentPayload = {
          candidateId,
          documentCategory,
          documentType,
          fileName: req.file.originalname,
          filePath,
          fileSize: req.file.size,
          mimeType: req.file.mimetype,
          uploadedBy: isCandidate ? (req.user.email || 'candidate') : (req.user.email || 'superadmin'),
          uploadedByUserId: isCandidate ? null : (isSuperAdmin ? req.user.id : null)
        };
        const document = await addVerificationDocument(organizationId, verification.id, documentPayload);
        try {
          const candidatesCollection = await getCandidatesCollection(organizationId);
          await updateOne(
            candidatesCollection,
            { id: candidateId },
            {
              verification_status: 'submission_pending',
              updated_at: new Date()
            }
          );
        } catch (updateError) {
          const isUnknownColumnError =
            updateError.code === 'ER_BAD_FIELD_ERROR' ||
            updateError.code === 1054 ||
            (updateError.message && (
              updateError.message.includes('verification_status') ||
              updateError.message.includes('Unknown column')
            ));
          if (isUnknownColumnError) {
            console.warn('verification_status column not found, skipping status update:', updateError.message);
          } else {
            throw updateError;
          }
        }
        res.status(201).json({ document });
      } catch (error) {
        console.error('Candidate document upload error:', error);
        res.status(500).json({ error: error.message || 'Failed to upload document' });
      }
    });
  }
);
router.put(
  '/documents/:documentId/status',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('status').notEmpty().withMessage('status is required').isIn(['verified', 'rejected', 'pending']).withMessage('status must be verified, rejected, or pending'),
    body('notes').optional().isString()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { documentId } = req.params;
      const { status, notes } = req.body;
      const result = await updateDocumentStatus(
        organizationId,
        documentId,
        status,
        notes
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to update document status' });
    }
  }
);
router.post(
  '/:verificationId/identification',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('identificationType').notEmpty().withMessage('identificationType is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await upsertVerificationIdentificationDetails(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to save identification details' });
    }
  }
);
router.post(
  '/:verificationId/personal',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('personalDetailsJson').notEmpty().withMessage('personalDetailsJson is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await upsertVerificationPersonalDetails(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to save personal details' });
    }
  }
);
router.post(
  '/:verificationId/education',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('educationType').notEmpty().withMessage('educationType is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await addVerificationEducation(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to add education' });
    }
  }
);
router.post(
  '/:verificationId/experience',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('experienceType').notEmpty().withMessage('experienceType is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await addVerificationExperience(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to add experience' });
    }
  }
);
router.post(
  '/:verificationId/emergency',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('contactName').notEmpty().withMessage('contactName is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await addVerificationEmergencyContact(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to add emergency contact' });
    }
  }
);
router.post(
  '/:verificationId/criminal',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('candidateId').notEmpty().withMessage('candidateId is required'),
    body('verificationType').notEmpty().withMessage('verificationType is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const { verificationId } = req.params;
      const result = await upsertVerificationCriminal(
        organizationId,
        verificationId,
        req.body.candidateId,
        req.body
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to save criminal verification' });
    }
  }
);
export default router;