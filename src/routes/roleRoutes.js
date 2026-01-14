import express from 'express';
import { body, validationResult } from 'express-validator';
import { getRolesCollection, getOrganizationsCollection, getUserRolesCollection } from '../db/index.js';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { findOne, insertOne, updateOne, find } from '../db/mysql.js';
import { resolveOrganizationId, getOrganizationContext } from '../utils/organizationResolver.js';
import { permissionGroups, permissionLabelMap } from '../constants/permissionCatalog.js';
const router = express.Router();
function buildPermissionMeta(permissionIds = [], permissionsObject = {}) {
  const ids = Array.isArray(permissionIds) ? permissionIds : [];
  const derivedIds =
    ids.length > 0
      ? ids
      : Object.keys(permissionsObject || {}).filter((key) => permissionsObject[key]);
  const uniqueIds = [...new Set(derivedIds)];
  return {
    permissionIds: uniqueIds,
    permissionLabels: uniqueIds.map((id) => permissionLabelMap[id] || id),
  };
}
async function createRoleForOrganization(organizationId, payload, res) {
  const rolesCollection = await getRolesCollection(organizationId);
  const {
    roleName,
    status = 'Active',
    permissions = {},
    permissionIds = [],
    dashboardVisibility = {},
    flowFeatures = [],
    dataAccess = {}
  } = payload;
  const existingRole = await findOne(rolesCollection, { name: roleName });
  if (existingRole) {
    return res.status(409).json({ error: 'Role already exists for this organization' });
  }
  const permissionMeta = buildPermissionMeta(permissionIds, permissions);
  const roleDocument = {
    name: roleName,
    scope_type: 'CLIENT_DEFINED',
    description: `Role: ${roleName}`,
    status,
    meta: JSON.stringify({
      permissions,
      permissionIds: permissionMeta.permissionIds,
      permissionLabels: permissionMeta.permissionLabels,
      dashboardVisibility,
      flowFeatures,
      dataAccess
    }),
    created_at: new Date(),
    updated_at: new Date()
  };
  const result = await insertOne(rolesCollection, roleDocument);
    return res.status(201).json({
      message: 'Role created successfully',
      roleId: result.insertId,
      role: {
        id: result.insertId,
        name: roleName,
        organizationId: organizationId,
        status,
        meta: {
          permissions,
          permissionIds: permissionMeta.permissionIds,
          permissionLabels: permissionMeta.permissionLabels,
          dashboardVisibility,
          flowFeatures,
          dataAccess
        }
      }
    });
}
router.post(
  '/',
  authenticateJWT,
  [
    body('roleName').notEmpty().withMessage('roleName is required'),
    body('status').optional().isString(),
    body('permissions').isObject().withMessage('permissions must be an object'),
    body('dashboardVisibility').optional().isObject(),
    body('flowFeatures')
      .optional()
      .custom(value => {
        if (Array.isArray(value)) return true;
        if (value && typeof value === 'object') return true;
        throw new Error('flowFeatures must be an object or array');
      }),
    body('dataAccess').optional().isObject(),
    body('organizationId').optional().isString().withMessage('organizationId must be a string')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { organizationId } = req.body;
      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required' });
      }
      let resolvedOrganizationId;
      try {
        resolvedOrganizationId = await resolveOrganizationId(organizationId);
      } catch (error) {
        return res.status(404).json({ error: error.message || 'Organization not found' });
      }
      const orgContext = await getOrganizationContext(organizationId);
      if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
        return res.status(403).json({ error: 'Cannot create roles for another organization' });
      }
      await createRoleForOrganization(resolvedOrganizationId, req.body, res);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to create role' });
    }
  }
);
router.get('/', authenticateJWT, async (req, res) => {
  try {
    const { organizationId } = req.query;
    if (organizationId) {
      let resolvedOrganizationId;
      try {
        resolvedOrganizationId = await resolveOrganizationId(organizationId);
      } catch (error) {
        return res.status(404).json({ error: error.message || 'Organization not found' });
      }
      const orgContext = await getOrganizationContext(organizationId);
      if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
        return res.status(403).json({ error: 'Cannot access roles for another organization' });
      }
      const rolesCollection = await getRolesCollection(resolvedOrganizationId);
      const roles = await find(rolesCollection, {});
      const payload = roles.map(role => {
        const meta = role.meta ? (typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta) : {};
        return {
          id: role.id,
          name: role.name,
          organizationId: resolvedOrganizationId,
          tenantId: orgContext.tenantId,
          status: role.status,
          meta: meta,
          isTemplate: role.isTemplate || false,
          createdAt: role.createdAt,
          updatedAt: role.updatedAt
        };
      });
      return res.json({ roles: payload });
    }
    if (req.user.tenantId !== 'superadmin') {
      return res.status(403).json({ error: 'organizationId is required for non-superadmin users' });
    }
    const organizationsCollection = await getOrganizationsCollection();
    const organizations = await find(organizationsCollection, {});
    const allRoles = [];
    try {
      const superadminOrg = await findOne(organizationsCollection, { tenantId: 'superadmin' });
      const superadminOrganizationId = superadminOrg?.organizationId || 'superadmin';
      const superadminOrganizationName = superadminOrg?.name || 'Super Admin';
      if (!superadminOrg) {
        console.warn('[RoleRoutes] Superadmin organization not found in database. Using fallback "superadmin"');
      } else {
        console.log(`[RoleRoutes] Found superadmin organization: organizationId=${superadminOrganizationId}, tenantId=${superadminOrg.tenantId}`);
      }
      const superadminRolesCollection = await getRolesCollection('superadmin');
      const superadminRoles = await find(superadminRolesCollection, {});
      const superadminRolesFormatted = superadminRoles.map(role => {
        const meta = role.meta ? (typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta) : {};
        return {
          id: role.id,
          name: role.name,
          organizationId: superadminOrganizationId,
          organizationName: superadminOrganizationName,
          tenantId: 'superadmin',
          status: role.status,
          meta: meta,
          isTemplate: role.isTemplate || false,
          createdAt: role.createdAt,
          updatedAt: role.updatedAt
        };
      });
      allRoles.push(...superadminRolesFormatted);
    } catch (error) {
      console.error(`Error fetching roles from superadmin database:`, error.message);
    }
    for (const org of organizations) {
      try {
        const rolesCollection = await getRolesCollection(org.organizationId);
        const roles = await find(rolesCollection, {});
        const orgRoles = roles.map(role => {
          const meta = role.meta ? (typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta) : {};
          return {
            id: role.id,
            name: role.name,
            organizationId: org.organizationId,
            organizationName: org.name,
            tenantId: org.tenantId,
            status: role.status,
            meta: meta,
            isTemplate: role.isTemplate || false,
            createdAt: role.createdAt,
            updatedAt: role.updatedAt
          };
        });
        allRoles.push(...orgRoles);
      } catch (error) {
        console.error(`Error fetching roles for organization ${org.organizationId}:`, error.message);
        continue;
      }
    }
    res.json({ roles: allRoles });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch roles' });
  }
});
function extractPermissionLabels(meta = {}) {
  if (Array.isArray(meta.permissionIds) && meta.permissionIds.length > 0) {
    return meta.permissionIds.map((id) => permissionLabelMap[id] || id);
  }
  if (meta.permissions && typeof meta.permissions === 'object') {
    return Object.keys(meta.permissions).map((key) => permissionLabelMap[key] || key);
  }
  return [];
}
async function countUsersWithRole(userRolesCollection, roleId) {
  const { pool, table } = userRolesCollection;
  const connection = await pool.getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT COUNT(*) AS count FROM \`${table}\` WHERE role_id = ?`,
      [roleId],
    );
    return rows?.[0]?.count || 0;
  } finally {
    connection.release();
  }
}
router.get('/superadmin/overview', authenticateJWT, requireSuperAdmin, async (req, res) => {
  try {
    const rolesCollection = await getRolesCollection('superadmin');
    const userRolesCollection = await getUserRolesCollection('superadmin');
    const roles = await find(rolesCollection, {});
    const normalizedRoles = await Promise.all(
      roles.map(async (role) => {
        const meta =
          role.meta && typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta || {};
        const permissions = extractPermissionLabels(meta);
        const users = await countUsersWithRole(userRolesCollection, role.id);
        const updatedOn = role.updatedAt || role.updated_at || role.createdAt || role.created_at || null;
        return {
          id: role.id,
          name: role.name,
          status: role.status || 'Active',
          permissions,
          users,
          updatedOn,
        };
      }),
    );
    res.json({
      roles: normalizedRoles,
      permissionsCatalog: permissionGroups,
    });
  } catch (error) {
    console.error('Failed to build superadmin role overview:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch role overview' });
  }
});
router.get('/permissions/catalog', authenticateJWT, requireSuperAdmin, (req, res) => {
  res.json({
    permissions: permissionGroups,
  });
});
router.get('/id/:roleId', authenticateJWT, async (req, res) => {
  try {
    const { organizationId } = req.query;
    const { roleId } = req.params;
    if (!organizationId) {
      return res.status(400).json({ error: 'organizationId query parameter is required' });
    }
    let resolvedOrganizationId;
    try {
      resolvedOrganizationId = await resolveOrganizationId(organizationId);
    } catch (error) {
      return res.status(404).json({ error: error.message || 'Organization not found' });
    }
    const orgContext = await getOrganizationContext(organizationId);
    if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
      return res.status(403).json({ error: 'Cannot access roles for another organization' });
    }
    let role;
    try {
      const rolesCollection = await getRolesCollection(resolvedOrganizationId);
      role = await findOne(rolesCollection, { id: roleId });
    } catch (error) {
      role = null;
    }
    if (!role) {
      return res.status(404).json({ error: 'Role not found' });
    }
    const meta = role.meta ? (typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta) : {};
    res.json({
      role: {
        id: role.id,
        name: role.name,
        organizationId: resolvedOrganizationId,
        tenantId: orgContext.tenantId,
        status: role.status,
        meta: meta,
        isTemplate: role.isTemplate || false,
        createdAt: role.createdAt,
        updatedAt: role.updatedAt
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch role' });
  }
});
router.put(
  '/id/:roleId',
  authenticateJWT,
  [
    body('roleName').optional().isString(),
    body('status').optional().isString(),
    body('permissions').optional().isObject(),
    body('dashboardVisibility').optional().isObject(),
    body('flowFeatures').optional().isObject(),
    body('dataAccess').optional().isObject()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      const { organizationId } = req.query;
      const { roleId } = req.params;
      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId query parameter is required' });
      }
      let resolvedOrganizationId;
      try {
        resolvedOrganizationId = await resolveOrganizationId(organizationId);
      } catch (error) {
        return res.status(404).json({ error: error.message || 'Organization not found' });
      }
      const orgContext = await getOrganizationContext(organizationId);
      if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
        return res.status(403).json({ error: 'Cannot update roles for another organization' });
      }
      const rolesCollection = await getRolesCollection(resolvedOrganizationId);
      const existingRole = await findOne(rolesCollection, { id: roleId });
      if (!existingRole) {
        return res.status(404).json({ error: 'Role not found' });
      }
      const updateDoc = {};
      if (req.body.roleName) {
        updateDoc.name = req.body.roleName;
      }
      if (req.body.status) {
        updateDoc.status = req.body.status;
      }
      if (req.body.permissions || req.body.dashboardVisibility || req.body.flowFeatures || req.body.dataAccess) {
        const existingMeta = existingRole.meta ? (typeof existingRole.meta === 'string' ? JSON.parse(existingRole.meta) : existingRole.meta) : {};
        const updatedMeta = {
          permissions: req.body.permissions || existingMeta.permissions || {},
          dashboardVisibility: req.body.dashboardVisibility || existingMeta.dashboardVisibility || {},
          flowFeatures: req.body.flowFeatures || existingMeta.flowFeatures || {},
          dataAccess: req.body.dataAccess || existingMeta.dataAccess || {}
        };
        updateDoc.meta = JSON.stringify(updatedMeta);
      }
      if (Object.keys(updateDoc).length === 0) {
        return res.status(400).json({ error: 'No fields provided to update' });
      }
      updateDoc.updatedAt = new Date();
      const result = await updateOne(
        rolesCollection,
        { id: roleId },
        updateDoc
      );
      if (result.matchedCount === 0) {
        return res.status(404).json({ error: 'Role not found' });
      }
      res.json({ message: 'Role updated successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to update role' });
    }
  }
);
router.post(
  '/:organizationId',
  authenticateJWT,
  [
    body('roleName').notEmpty().withMessage('roleName is required'),
    body('status').optional().isString(),
    body('permissions').isObject().withMessage('permissions must be an object'),
    body('dashboardVisibility').optional().isObject(),
    body('flowFeatures').optional().isObject(),
    body('dataAccess').optional().isObject()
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
      let resolvedOrganizationId;
      try {
        resolvedOrganizationId = await resolveOrganizationId(organizationId);
      } catch (error) {
        return res.status(404).json({ error: error.message || 'Organization not found' });
      }
      const orgContext = await getOrganizationContext(organizationId);
      if (req.user.tenantId !== 'superadmin' && req.user.tenantId !== orgContext.tenantId) {
        return res.status(403).json({ error: 'Cannot create roles for another organization' });
      }
      await createRoleForOrganization(resolvedOrganizationId, req.body, res);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed to create role' });
    }
  }
);
export default router;