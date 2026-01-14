import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticateJWT } from '../middleware/authMiddleware.js';
import { resolveTenantId, getOrganizationContext } from '../utils/organizationResolver.js';
import {
  createSimpleJobForAdmin,
  listSimpleJobsWithCandidates,
  createCandidateForJob,
  listCandidatesForJob,
  listJobsWithCandidateDetails
} from '../services/jobCandidateService.js';
const router = express.Router();
const simpleJobRules = [
  body('organizationId').notEmpty().withMessage('organizationId is required'),
  body('title').notEmpty().withMessage('title is required'),
  body('description').optional().isString(),
  body('status').optional().isString(),
  body('jobType').optional().isString(),
  body('location').optional().isString(),
  body('salaryRange').optional().isString(),
  body('jobCode').optional().isString(),
  body('clientId')
    .optional({ nullable: true })
    .custom(value => value === null || typeof value === 'string')
    .withMessage('clientId must be a string or null'),
  body('vendorId')
    .optional({ nullable: true })
    .custom(value => value === null || typeof value === 'string')
    .withMessage('vendorId must be a string or null')
];
const candidateRules = [
  body('organizationId').notEmpty().withMessage('organizationId is required'),
  body('name').notEmpty().withMessage('name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('clientId')
    .optional({ nullable: true })
    .custom(value => value === null || typeof value === 'string')
    .withMessage('clientId must be a string or null'),
  body('vendorId').optional().isString(),
  body('phoneNumber').optional().isString(),
  body('status').optional().isString(),
  body('notes').optional().isString(),
  body('password').optional().isString().isLength({ min: 6 })
];
router.post('/simple/jobs', authenticateJWT, simpleJobRules, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    if (req.user.userType === 'VENDOR_USER') {
      return res.status(403).json({ error: 'Vendors cannot create jobs' });
    }
    const { organizationId, vendorId, createdBy, ...jobPayload } = req.body;
    let orgContext;
    try {
      orgContext = await getOrganizationContext(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot create jobs for another organization' });
    }
    const createdByUserId = createdBy || req.user.id;
    const job = await createSimpleJobForAdmin(
      orgContext.organizationId,
      createdByUserId,
      jobPayload,
      { vendorId: vendorId || null }
    );
    res.status(201).json({ message: 'Job created successfully', job });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to create job' });
  }
});
router.get('/simple/jobs', authenticateJWT, async (req, res) => {
  try {
    const { organizationId, vendorId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId query parameter is required' });
    }
    let orgContext;
    try {
      orgContext = await getOrganizationContext(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot access another organization\'s jobs' });
    }
    const jobs = await listSimpleJobsWithCandidates(orgContext.organizationId, {
      vendorId: vendorId || null
    });
    res.json({ jobs });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch jobs' });
  }
});
router.get('/simple/jobs-with-candidates', authenticateJWT, async (req, res) => {
  try {
    const { organizationId, vendorId, view } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId query parameter is required' });
    }
    let orgContext;
    try {
      orgContext = await getOrganizationContext(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot access another organization\'s jobs' });
    }
    let effectiveVendorId = vendorId || null;
    if (req.user.userType === 'VENDOR_USER') {
      if (!req.user.vendorId) {
        return res.status(403).json({ error: 'Vendor ID missing in token' });
      }
      if (effectiveVendorId && effectiveVendorId !== req.user.vendorId) {
        return res.status(403).json({ error: 'Cannot access another vendor\'s jobs' });
      }
      effectiveVendorId = req.user.vendorId;
    }
    const jobs = await listJobsWithCandidateDetails(orgContext.organizationId, {
      vendorId: effectiveVendorId
    });
    if (view === 'candidates') {
      const candidates = jobs.flatMap(entry =>
        entry.candidates.map(candidate => ({
          ...candidate,
          jobId: candidate.jobId,
          jobCandidateId: candidate.jobCandidateId
        }))
      );
      return res.json({ candidates });
    }
    res.json({ jobs });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch jobs with candidates' });
  }
});
router.post('/simple/jobs/:jobId/candidates', authenticateJWT, candidateRules, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { organizationId } = req.body;
    const { jobId } = req.params;
    let orgContext;
    try {
      orgContext = await getOrganizationContext(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot add candidates to another organization\'s jobs' });
    }
    const candidate = await createCandidateForJob(orgContext.organizationId, jobId, req.user, req.body);
    res.status(201).json({ message: 'Candidate added successfully', candidate });
  } catch (error) {
    let status = 400;
    if (error.message?.includes('not found')) {
      status = 404;
    } else if (error.message?.includes('another vendor')) {
      status = 403;
    }
    res.status(status).json({ error: error.message || 'Failed to add candidate' });
  }
});
router.get('/simple/jobs/:jobId/candidates', authenticateJWT, async (req, res) => {
  try {
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId query parameter is required' });
    }
    const { jobId } = req.params;
    let orgContext;
    try {
      orgContext = await getOrganizationContext(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot access another organization\'s candidates' });
    }
    const candidates = await listCandidatesForJob(orgContext.organizationId, jobId);
    res.json({ candidates });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch candidates' });
  }
});
export default router;