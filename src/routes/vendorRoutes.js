import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticateJWT } from '../middleware/authMiddleware.js';
import { forbidCandidateAccess } from '../middleware/accessControl.js';
import { createVendorWithUser, getVendors, getVendorById, updateVendor, deleteVendor, createVendorSubUser, listVendorUsers, createVendorRole } from '../services/vendorService.js';
import { listCandidatesForVendor } from '../services/vendorCandidateService.js';
import { resolveTenantId } from '../utils/organizationResolver.js';
const router = express.Router();
router.post(
  '/',
  authenticateJWT,
  forbidCandidateAccess,
  [
    body('organizationId').notEmpty().withMessage('organizationId is required'),
    body('vendor.name').notEmpty().withMessage('Vendor name is required'),
    body('vendor.email').isEmail().withMessage('Valid vendor email is required'),
    body('vendor.phoneNumber').optional().isString(),
    body('vendor.contactName').optional().isString(),
    body('vendor.roleId').optional().isString(),
    body('vendor.modules').optional().isObject(),
    body('vendor.permissions').optional().isObject(),
    body('user.name').optional().isString()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { organizationId, vendor, user } = req.body;
      let resolvedTenantId;
      try {
        resolvedTenantId = await resolveTenantId(organizationId);
      } catch (error) {
        return res.status(404).json({ error: error.message || 'Organization not found' });
      }
      if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== resolvedTenantId) {
        return res.status(403).json({ error: 'Cannot create vendors for another organization' });
      }
      const result = await createVendorWithUser(organizationId, vendor, user);
      res.status(201).json({
        message: 'Vendor created successfully',
        ...result
      });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Failed to create vendor' });
    }
  }
);
router.get('/', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const vendors = await getVendors(organizationId);
    res.json({ vendors });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch vendors' });
  }
});
router.get('/:vendorId', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const vendor = await getVendorById(organizationId, vendorId);
    if (!vendor) {
      return res.status(404).json({ error: 'Vendor not found' });
    }
    res.json({ vendor });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch vendor' });
  }
});
router.put('/:vendorId', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { organizationId, ...updateData } = req.body;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const vendor = await updateVendor(organizationId, vendorId, updateData);
    res.json({
      message: 'Vendor updated successfully',
      vendor
    });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Failed to update vendor' });
  }
});
router.delete('/:vendorId', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const result = await deleteVendor(organizationId, vendorId);
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Failed to delete vendor' });
  }
});
router.post(
  '/:vendorId/users',
  authenticateJWT,
  forbidCandidateAccess,
  [
    body('organizationId').notEmpty().withMessage('organizationId is required'),
    body('name').notEmpty().withMessage('name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('phoneNumber').optional().isString(),
    body('password').optional().isString().isLength({ min: 6 }),
    body('username').optional().isString(),
    body('roleId').optional().isString(),
    body('modules').optional().isObject(),
    body('permissions').optional().isObject()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { vendorId } = req.params;
      const { organizationId, ...payload } = req.body;
      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required' });
      }
      const result = await createVendorSubUser(organizationId, vendorId, payload, req.user);
      res.status(201).json({
        message: 'Vendor sub user created successfully',
        ...result
      });
    } catch (error) {
      const status = error.message && error.message.toLowerCase().includes('access') ? 403 : 400;
      res.status(status).json({ error: error.message || 'Failed to create vendor sub user' });
    }
  }
);
router.post(
  '/:vendorId/roles',
  authenticateJWT,
  forbidCandidateAccess,
  [
    body('organizationId').notEmpty().withMessage('organizationId is required'),
    body('roleName').notEmpty().withMessage('roleName is required'),
    body('permissions').optional().isObject(),
    body('dashboardVisibility').optional().isObject(),
    body('flowFeatures').optional().isArray(),
    body('dataAccess').optional().isObject(),
    body('status').optional().isString()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { vendorId } = req.params;
      const { organizationId, ...payload } = req.body;
      const result = await createVendorRole(organizationId, vendorId, payload, req.user);
      res.status(201).json(result);
    } catch (error) {
      const status = error.message && error.message.toLowerCase().includes('vendor') ? 403 : 400;
      res.status(status).json({ error: error.message || 'Failed to create vendor role' });
    }
  }
);
router.get('/:vendorId/users', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const users = await listVendorUsers(organizationId, vendorId, req.user);
    res.json({ users });
  } catch (error) {
    const status = error.message && error.message.toLowerCase().includes('access') ? 403 : 400;
    res.status(status).json({ error: error.message || 'Failed to fetch vendor users' });
  }
});
router.get('/:vendorId/candidates', authenticateJWT, forbidCandidateAccess, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { organizationId } = req.query;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    const candidates = await listCandidatesForVendor(organizationId, vendorId, req.user);
    res.json({ candidates });
  } catch (error) {
    const status = error.message && error.message.toLowerCase().includes('access') ? 403 : 400;
    res.status(status).json({ error: error.message || 'Failed to fetch vendor candidates' });
  }
});
export default router;