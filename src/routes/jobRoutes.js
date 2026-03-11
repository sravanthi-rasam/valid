import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { createJob, getAllJobs, getJobById, updateJob, deleteJob, getCandidateVisibleJobs } from '../services/jobService.js';
import { v4 as uuidv4 } from 'uuid';
const router = express.Router();
router.post(
  '/',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('title').notEmpty().withMessage('title is required'),
    body('category').optional().isString(),
    body('location').optional().isString(),
    body('workMode').optional().isString(),
    body('jobType').optional().isString(),
    body('jobStatus').optional().isString(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.user.tenantId;
      const userId = req.user.id;
      const job = await createJob(tenantId, req.body, userId);
      res.status(201).json({
        message: 'Job created successfully',
        job
      });
    } catch (error) {
      if (error.message && error.message.includes('Missing required fields')) {
        return res.status(400).json({
          error: error.message,
          missingFields: error.message.match(/Missing required fields: (.+)/)?.[1]?.split(', ') || []
        });
      }
      res.status(500).json({ error: error.message || 'Failed to create job' });
    }
  }
);
router.get('/candidate', authenticateJWT, async (req, res) => {
  try {
    const tenantId = req.user.tenantId || 'superadmin';
    const jobs = await getCandidateVisibleJobs(tenantId);
    res.json({ jobs });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch jobs' });
  }
});
router.get('/', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const jobs = await getAllJobs(tenantId);
    res.json({ jobs });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch jobs' });
  }
});
router.get('/:id', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const job = await getJobById(tenantId, id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json({ job });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch job' });
  }
});
router.get('/:id/candidates', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const { listCandidatesForJob } = await import('../services/jobCandidateService.js');
    const candidates = await listCandidatesForJob(tenantId, id);
    res.json({ candidates });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch candidates' });
  }
});
router.put(
  '/:id',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const tenantId = req.user.tenantId;
      const { id } = req.params;
      const job = await updateJob(tenantId, id, req.body);
      res.json({
        message: 'Job updated successfully',
        job
      });
    } catch (error) {
      if (error.message === 'Job not found') {
        return res.status(404).json({ error: error.message });
      }
      res.status(500).json({ error: error.message || 'Failed to update job' });
    }
  }
);
router.delete('/:id', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    await deleteJob(tenantId, id);
    res.json({ message: 'Job deleted successfully' });
  } catch (error) {
    if (error.message === 'Job not found') {
      return res.status(404).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to delete job' });
  }
});
export default router;