import express from 'express';
import { body, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import { login, signup, getUserInfo, refreshAccessToken, logout } from '../services/authService.js';
import { config } from '../config/index.js';
import { getUserSessions, revokeSessionBySessionId, updateSessionXSRFToken } from '../services/sessionService.js';
import {
  createOrganizationWithAdmin,
  getAdminOrganizations,
  getAdminCreditsList,
  getAdminCreditsByOrg,
  getAdminPaymentsList,
  getAdminPaymentByOrg,
  updateAdminCredits,
  activateAdmin
} from '../services/organizationService.js';
import { getAllAdmins, getAllCandidates, getAllAdminsAndCandidates, getDashboardStats, softDeleteCandidate, restoreCandidate, toggleUserStatus } from '../services/superadminService.js';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { getRolesCollection } from '../db/index.js';
import { findOne } from '../db/mysql.js';
import { generateXSRFToken, validateXSRFToken } from '../utils/xsrfToken.js';
const router = express.Router();
router.post('/signup',
  [
    body('name').notEmpty().withMessage('Name is required'),
    body('email').isEmail().withMessage('Email must be valid'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.headers['x-tenant-id'] || 'default';
      const { name, email, password } = req.body;
      const user = await signup(name, email, password, tenantId);
      res.status(201).json({
        message: 'User created successfully',
        user: user
      });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Signup failed' });
    }
  }
);
router.post('/login',
  [
    body('username').optional().isEmail().withMessage('Username must be a valid email'),
    body('email').optional().isEmail().withMessage('Email must be valid'),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.headers['x-tenant-id'] || req.tenantId || 'superadmin';
      const { username, email, password } = req.body;
      const loginIdentity = username || email;

      if (!loginIdentity) {
        return res.status(400).json({ error: 'Username or Email is required' });
      }

      const deviceInfo = {
        ip: req.headers['x-forwarded-for'] || req.ip || 'unknown',
        userAgent: req.headers['user-agent'] || 'unknown',
      };
      const result = await login(loginIdentity, password, tenantId, deviceInfo);
      const xsrfToken = generateXSRFToken();
      await updateSessionXSRFToken(result.sessionId, xsrfToken);
      const baseCookieOptions = {
        path: '/',
        secure: false,
        sameSite: 'lax',
      };
      res.cookie('refresh_token', result.refreshToken, {
        ...baseCookieOptions,
        httpOnly: true,
        maxAge: config.jwt.refreshTokenExpires * 1000,
      });
      res.cookie('XSRF-TOKEN', xsrfToken, {
        ...baseCookieOptions,
        httpOnly: false,
        maxAge: config.jwt.refreshTokenExpires * 1000,
      });
      res.json({
        message: 'Login Successful',
        accessToken: result.accessToken
      });
    } catch (error) {
      res.status(401).json({ error: error.message || 'Authentication failed' });
    }
  }
);
router.post('/candidate/login',
  [
    body('username').optional().isEmail().withMessage('Username must be a valid email'),
    body('email').optional().isEmail().withMessage('Email must be valid'),
    body('password').notEmpty().withMessage('Password is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.headers['x-tenant-id'] || req.tenantId || 'superadmin';
      const { username, email, password } = req.body;
      const loginIdentity = username || email;

      if (!loginIdentity) {
        return res.status(400).json({ error: 'Username or Email is required' });
      }

      const deviceInfo = {
        ip: req.headers['x-forwarded-for'] || req.ip || 'unknown',
        userAgent: req.headers['user-agent'] || 'unknown'
      };
      const result = await login(loginIdentity, password, tenantId, deviceInfo, {
        allowedUserTypes: ['CANDIDATE']
      });
      const xsrfToken = generateXSRFToken();
      await updateSessionXSRFToken(result.sessionId, xsrfToken);
      const baseCookieOptions = {
        path: '/',
        secure: false,
        sameSite: 'lax'
      };
      res.cookie('refresh_token', result.refreshToken, {
        ...baseCookieOptions,
        httpOnly: true,
        maxAge: config.jwt.refreshTokenExpires * 1000
      });
      res.cookie('XSRF-TOKEN', xsrfToken, {
        ...baseCookieOptions,
        httpOnly: false,
        maxAge: config.jwt.refreshTokenExpires * 1000
      });
      res.json({
        message: 'Candidate login successful',
        accessToken: result.accessToken
      });
    } catch (error) {
      res.status(401).json({ error: error.message || 'Authentication failed' });
    }
  }
);
router.get('/me', authenticateJWT, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const refreshToken = req.headers['x-refresh-token'] || req.body.refreshToken;
    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }
    const userInfo = await getUserInfo(refreshToken, tenantId);
    res.json(userInfo);
  } catch (error) {
    res.status(401).json({ error: error.message || 'Unauthorized' });
  }
});
router.post('/refresh', async (req, res) => {
  try {
    let refreshToken = req.cookies?.refresh_token;
    if (!refreshToken) {
      refreshToken = req.body.refreshToken || req.headers['x-refresh-token'];
    }
    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }
    const xsrfTokenCookie = req.cookies?.['XSRF-TOKEN'];
    const xsrfTokenHeader = req.headers['x-csrf-token'] || req.headers['X-CSRF-Token'];
    if (!xsrfTokenCookie || !xsrfTokenHeader) {
      return res.status(403).json({ error: 'XSRF token required' });
    }
    if (!validateXSRFToken(xsrfTokenCookie, xsrfTokenHeader)) {
      return res.status(403).json({ error: 'Invalid XSRF token' });
    }
    const deviceInfo = {
      ip: req.headers['x-forwarded-for'] || req.ip || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    };
    const result = await refreshAccessToken(refreshToken, deviceInfo);
    res.json({
      message: 'Token refreshed successfully',
      accessToken: result.accessToken
    });
  } catch (error) {
    res.status(401).json({ error: error.message || 'Token refresh failed' });
  }
});
router.post('/create-admin',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('organizationName').notEmpty().withMessage('Organization name is required').isLength({ max: 8 }).withMessage('Organization name must be maximum 8 characters'),
    body('email').isEmail().withMessage('Email must be valid'),
    body('phoneNumber').notEmpty().withMessage('Phone number is required'),
    body('roleId').optional().isString().withMessage('roleId must be a valid UUID string if provided')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.user.tenantId;
      if (tenantId !== 'superadmin') {
        return res.status(403).json({ error: 'Only superadmin can create admins' });
      }
      const { organizationName, email, phoneNumber, roleId } = req.body;
      let roleTemplate = null;
      let roleMeta = null;
      if (roleId) {
        try {
          const rolesCollection = await getRolesCollection('superadmin');
          const { pool, table } = rolesCollection;
          const connection = await pool.getConnection();
          try {
            const [rows] = await connection.execute(
              `SELECT * FROM \`${table}\` WHERE id = ?`,
              [roleId]
            );
            if (rows.length > 0) {
              roleTemplate = rows[0];
            }
          } finally {
            connection.release();
          }
          if (roleTemplate) {
            if (roleTemplate.meta && typeof roleTemplate.meta === 'string') {
              roleMeta = JSON.parse(roleTemplate.meta);
            } else {
              roleMeta = roleTemplate.meta;
            }
          } else {
            const { pool, table } = rolesCollection;
            const connection = await pool.getConnection();
            try {
              const [allRoles] = await connection.execute(
                `SELECT id, name FROM \`${table}\``
              );
              return res.status(404).json({
                error: 'Role template not found in superadmin tenant',
                details: `Role with ID ${roleId} not found. Available roles:`,
                availableRoles: allRoles.map(r => ({ id: r.id, name: r.name }))
              });
            } finally {
              connection.release();
            }
          }
        } catch (error) {
          console.error('Error fetching role template:', error);
          return res.status(500).json({
            error: 'Failed to fetch role template',
            details: error.message
          });
        }
      } else {
        roleMeta = null;
      }
      let roleName = null;
      if (roleTemplate) {
        roleName = roleTemplate.name;
      } else {
        roleName = 'ADMIN';
      }
      const result = await createOrganizationWithAdmin(
        organizationName,
        email,
        phoneNumber,
        roleMeta,
        roleName
      );
      res.status(201).json({
        message: 'Organization and admin created successfully',
        id: result.organization.id,
        organizationId: result.organization.organizationId,
        organizationName: result.organization.name,
        email: result.organization.email,
        phoneNumber: result.organization.phoneNumber,
        role: result.admin.role,
        tenantId: result.organization.tenantId,
        username: result.admin.username,
        adminUserId: result.admin.id,
        adminStatus: result.admin.status,
        isActive: result.organization.isActive,
        isSubscribed: result.organization.isSubscribed,
        defaultPassword: result.admin.password
      });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Failed to create organization and admin' });
    }
  }
);
router.get(
  '/admins',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const admins = await getAdminOrganizations();
      res.json({ admin: admins });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch admin organizations' });
    }
  }
);
router.get(
  '/admins-credits',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const credits = await getAdminCreditsList();
      res.json({ credits });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch admin credits' });
    }
  }
);
router.get(
  '/admins/:organizationId/credits',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const credits = await getAdminCreditsByOrg(organizationId);
      if (!credits) {
        return res.status(404).json({ error: 'Credits not found for this organization' });
      }
      res.json({ credits });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch admin credits' });
    }
  }
);
router.get(
  '/admins-payments',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const payments = await getAdminPaymentsList();
      res.json({ payment: payments });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch admin payments' });
    }
  }
);
router.get(
  '/admins/:organizationId/payment',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const payment = await getAdminPaymentByOrg(organizationId);
      if (!payment) {
        return res.json({ payment: null });
      }
      res.json({ payment });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch admin payment details' });
    }
  }
);
router.put(
  '/admins/:organizationId/credits',
  authenticateJWT,
  requireSuperAdmin,
  [
    body('screeningBalance').isInt({ min: 0 }),
    body('screeningPrice').isNumeric(),
    body('shortScreenBalance').isInt({ min: 0 }),
    body('shortScreenPrice').isNumeric(),
    body('aiAssessBalance').isInt({ min: 0 }),
    body('aiAssessPrice').isNumeric(),
    body('bgVerifyBalance').isInt({ min: 0 }),
    body('bgVerifyPrice').isNumeric(),
    body('paymentDone').optional({ nullable: true }).isBoolean(),
    body('transactionId').optional({ nullable: true }).isString(),
    body('transactionDate').optional({ nullable: true }).isISO8601(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { organizationId } = req.params;
      await updateAdminCredits(organizationId, req.body);
      res.json({ message: 'Admin credits updated successfully' });
    } catch (error) {
      const message = error?.message || 'Failed to update admin credits';
      const status = message.includes('at least') || message.includes('not found') ? 400 : 500;
      res.status(status).json({ error: message });
    }
  }
);
router.post('/logout', authenticateJWT, async (req, res) => {
  try {
    const refreshToken = req.body.refreshToken || req.headers['x-refresh-token'] || req.cookies?.refresh_token;
    if (refreshToken) {
      await logout(refreshToken);
    }
    const baseCookieOptions = {
      path: '/',
      secure: false,
      sameSite: 'lax',
    };
    res.clearCookie('refresh_token', {
      ...baseCookieOptions,
      httpOnly: true,
    });
    res.clearCookie('access_token', {
      ...baseCookieOptions,
      httpOnly: false,
    });
    res.clearCookie('XSRF-TOKEN', {
      ...baseCookieOptions,
      httpOnly: false,
    });
    res.clearCookie('refresh', {
      ...baseCookieOptions,
      httpOnly: true,
    });
    res.json({ message: 'Logout successful' });
  } catch (error) {
    res.status(500).json({ error: 'Logout failed' });
  }
});
router.get('/admin/sessions', authenticateJWT, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId query parameter required' });
    }
    const sessions = await getUserSessions(userId, tenantId);
    res.json({ sessions });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to get sessions' });
  }
});
router.post('/admin/revoke-session', authenticateJWT, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { sessionId } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: 'sessionId is required' });
    }
    const revoked = await revokeSessionBySessionId(sessionId, tenantId);
    if (revoked) {
      res.json({ message: 'Session revoked successfully' });
    } else {
      res.status(404).json({ error: 'Session not found' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to revoke session' });
  }
});
router.get('/superadmin/all-admins', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const admins = await getAllAdmins();
    res.json({
      admins,
      total: admins.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch admins' });
  }
});
router.get('/superadmin/all-data', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const data = await getAllAdminsAndCandidates();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch data' });
  }
});
router.get('/superadmin/dashboard-stats', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const stats = await getDashboardStats();
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch dashboard stats' });
  }
});
router.get('/superadmin/all-candidates', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const includeDeleted = req.query.includeDeleted === 'true';
    const candidates = await getAllCandidates(includeDeleted);
    res.json({
      candidates,
      total: candidates.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch candidates' });
  }
});
router.post('/superadmin/candidates/:candidateId/soft-delete', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const { candidateId } = req.params;
    await softDeleteCandidate(candidateId);
    res.json({ message: 'Candidate soft deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to soft delete candidate' });
  }
});
router.post('/superadmin/candidates/:candidateId/restore', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const { candidateId } = req.params;
    await restoreCandidate(candidateId);
    res.json({ message: 'Candidate restored successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to restore candidate' });
  }
});
router.post('/superadmin/users/:userId/toggle-status', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const { userId } = req.params;
    const { organizationId } = req.query;
    const { isActive } = req.body;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId is required' });
    }
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'isActive (boolean) is required in request body' });
    }
    const result = await toggleUserStatus(userId, organizationId, isActive);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to toggle user status' });
  }
});
router.post(
  '/admins/:organizationId/activate',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      await activateAdmin(organizationId);
      res.json({ message: 'Admin activated successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to activate admin' });
    }
  }
);
export default router;