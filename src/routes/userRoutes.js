import express from 'express';
import { body, validationResult } from 'express-validator';
import bcrypt from 'bcryptjs';
import { getUsersCollection, getRolesCollection, getUserRolesCollection } from '../db/index.js';
import { findOne, insertOne } from '../db/mysql.js';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { getAllAdmins } from '../services/superadminService.js';
const router = express.Router();
function generateUsername(email) {
  const base = email.split('@')[0];
  return `${base}`.substring(0, 20);
}
function generateTemporaryPassword() {
  return `Temp@${Math.random().toString(36).slice(-6)}`;
}
router.get(
  '/superadmin/all',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const admins = await getAllAdmins();
      res.json({
        users: admins,
        total: admins.length
      });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to fetch users' });
    }
  }
);
router.post(
  '/:organizationId',
  authenticateJWT,
  [
    body('name').notEmpty().withMessage('name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('password').optional().isLength({ min: 6 }).withMessage('password must be at least 6 characters'),
    body('phoneNumber').optional().isString(),
    body('roleId').notEmpty().withMessage('roleId is required'),
    body('status').optional().isIn(['Active', 'Inactive', 'active', 'inactive']),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const tenantId = req.user.tenantId;
      const { organizationId } = req.params;
      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required in path' });
      }
      if (tenantId !== organizationId) {
        return res.status(403).json({ error: 'Tenant mismatch: token tenant and path organizationId must match' });
      }
      const { name, email, password, phoneNumber, roleId, status } = req.body;
      if (tenantId !== 'superadmin' && !password) {
        return res.status(400).json({ error: 'password is required' });
      }
      const usersCollection = await getUsersCollection(organizationId);
      const existingUser = await findOne(usersCollection, { email });
      if (existingUser) {
        return res.status(409).json({ error: 'User already exists with this email' });
      }
      const rolesCollection = await getRolesCollection(organizationId);
      const role = await findOne(rolesCollection, { id: roleId });
      if (!role) {
        return res.status(404).json({ error: 'Role not found for this tenant' });
      }
      const passwordToUse = 'Admin@123';
      const passwordHash = await bcrypt.hash(passwordToUse, 10);
      const username = generateUsername(email);
      const userStatus = status ? status.toLowerCase() : 'active';
      const userType = tenantId === 'superadmin' ? 'SUPERADMIN_USER' : 'ADMIN';
      const userDoc = {
        username,
        name,
        email,
        phone_number: phoneNumber || '',
        password_hash: passwordHash,
        user_type: userType,
        status: userStatus,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      const insertResult = await insertOne(usersCollection, userDoc);
      const userId = insertResult.insertId;
      const userRolesCollection = await getUserRolesCollection(organizationId);
      const now = new Date();
      await insertOne(userRolesCollection, {
        user_id: userId,
        role_id: role.id,
        client_id: null,
        vendor_id: null,
        assigned_at: now,
        created_at: now,
      });
      const responsePayload = {
        message: 'User created successfully',
        user: {
          id: userId,
          name,
          email,
          phoneNumber: phoneNumber || '',
          username,
          password: passwordToUse,
          role: {
            id: role.id,
            name: role.name,
            status: role.status || 'Active'
          }
        }
      };
      res.status(201).json(responsePayload);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to create user' });
    }
  }
);
export default router;