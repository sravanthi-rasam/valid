import { getVendorsCollection, getUsersCollection, getRolesCollection, getUserRolesCollection } from '../db/index.js';
import { findOne, insertOne, updateOne, find } from '../db/mysql.js';
import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { resolveOrganizationId, resolveTenantId, getOrganizationContext } from '../utils/organizationResolver.js';

const LEGACY_VENDOR_ROLE_NAME = 'VENDOR_USER';
const MODULE_NAME_MAP = {
  dashboard: 'Dashboard',
  jobs: 'Jobs',
  job: 'Jobs',
  candidate: 'Candidates',
  candidates: 'Candidates'
};
const VALID_ACTIONS = ['READ', 'WRITE'];

function normalizeActions(value) {
  if (value === true) {
    return ['READ'];
  }

  if (typeof value === 'string') {
    const action = value.toUpperCase();
    return VALID_ACTIONS.includes(action) ? [action] : [];
  }

  if (Array.isArray(value)) {
    const actions = value
      .map(action => (typeof action === 'string' ? action.toUpperCase() : ''))
      .filter(action => VALID_ACTIONS.includes(action));
    return [...new Set(actions)];
  }

  return [];
}

function buildVendorRoleMeta(modulesConfig = null) {
  const defaultPermissions = {
    Dashboard: ['READ'],
    Jobs: ['READ', 'WRITE'],
    Candidates: ['READ', 'WRITE']
  };

  if (!modulesConfig || typeof modulesConfig !== 'object') {
    return {
      permissions: defaultPermissions,
      dashboardVisibility: {
        dashboardPage: { required: 'Dashboard:READ', permission: ['READ'] },
        jobsStatisticsCard: { required: 'Jobs:READ', permission: ['READ'] },
        candidatesStatisticsCard: { required: 'Candidates:READ', permission: ['READ'] }
      },
      flowFeatures: [],
      dataAccess: {
        Dashboard: 'OWN',
        Jobs: 'OWN',
        Candidates: 'OWN'
      }
    };
  }

  const normalizedPermissions = {};

  for (const [key, value] of Object.entries(modulesConfig)) {
    const moduleKey = MODULE_NAME_MAP[key.toLowerCase()];
    if (!moduleKey) continue;

    const actions = normalizeActions(value);
    if (actions.length > 0) {
      normalizedPermissions[moduleKey] = actions;
    }
  }

  const permissions = {
    Dashboard: normalizedPermissions.Dashboard || [],
    Jobs: normalizedPermissions.Jobs || [],
    Candidates: normalizedPermissions.Candidates || []
  };

  const dataAccess = {
    Dashboard: permissions.Dashboard.length > 0 ? 'OWN' : 'NONE',
    Jobs: permissions.Jobs.length > 0 ? 'OWN' : 'NONE',
    Candidates: permissions.Candidates.length > 0 ? 'OWN' : 'NONE'
  };

  return {
    permissions,
    dashboardVisibility: {
      dashboardPage: { required: 'Dashboard:READ', permission: ['READ'] },
      jobsStatisticsCard: { required: 'Jobs:READ', permission: ['READ'] },
      candidatesStatisticsCard: { required: 'Candidates:READ', permission: ['READ'] }
    },
    flowFeatures: [],
    dataAccess
  };
}

async function getVendorByTenant(vendorsCollection, vendorId) {
  const vendor = await findOne(vendorsCollection, { id: vendorId });
  if (!vendor) {
    throw new Error('Vendor not found');
  }
  return vendor;
}

function parseRoleMeta(meta) {
  if (!meta) return {};
  if (typeof meta === 'object') return meta;
  try {
    return JSON.parse(meta);
  } catch (error) {
    return {};
  }
}

function roleHasVendorAdminAccess(role, vendorId) {
  if (!role) {
    return false;
  }

  if (role.name === LEGACY_VENDOR_ROLE_NAME) {
    return true;
  }

  if (role.name === `VENDOR_ADMIN_${vendorId}`) {
    return true;
  }

  const meta = parseRoleMeta(role.meta);
  if (meta.vendorAdmin && (!meta.vendorId || meta.vendorId === vendorId)) {
    return true;
  }

  return false;
}

/**
 * Create a vendor with a default vendor user
 */
export async function createVendorWithUser(organizationId, vendorData, userData = {}) {
  // Get organization context to get both organizationId (UUID) and tenantId (database name)
  const orgContext = await getOrganizationContext(organizationId);
  const organizationIdResolved = orgContext.organizationId;
  const adminTenantId = orgContext.tenantId; // This is the admin's database name
  
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  const usersCollection = await getUsersCollection(organizationIdResolved);
  const rolesCollection = await getRolesCollection(organizationIdResolved);
  const userRolesCollection = await getUserRolesCollection(organizationIdResolved);
  
  // Check if vendor already exists
  const existingVendor = await findOne(vendorsCollection, {
    email: vendorData.email
  });
  
  if (existingVendor) {
    throw new Error('Vendor already exists with this email');
  }
  
  // Create vendor
  const vendor = {
    id: uuidv4(),
    name: vendorData.name,
    email: vendorData.email,
    phone_number: vendorData.phoneNumber || null,
    status: 'active',
    created_at: new Date(),
    updated_at: new Date()
  };
  
  await insertOne(vendorsCollection, vendor);
  
  // Derive vendor contact info
  const contactName = (userData && userData.name) || vendorData.contactName || vendorData.name;
  const userEmail = vendorData.email;
  const userPhone = (userData && userData.phoneNumber) || vendorData.phoneNumber || null;
  
  // Ensure user email is unique
  const existingUser = await findOne(usersCollection, {
    email: userEmail
  });
  
  if (existingUser) {
    throw new Error('User already exists with this email');
  }
  
  // Generate credentials
  const generatedUsername = generateVendorUsername(contactName || vendorData.name || 'vendor');
  const generatedPassword = 'Admin@123';
  const passwordHash = await bcrypt.hash(generatedPassword, 10);

  // Determine which role to assign
  let assignedRole = null;
  let vendorRoleMeta = null;

  const providedRoleId = (vendorData.roleId || '').trim();

  if (providedRoleId) {
    assignedRole = await findOne(rolesCollection, { id: providedRoleId });
    if (!assignedRole) {
      throw new Error('Provided roleId not found in this organization');
    }
    vendorRoleMeta = parseRoleMeta(assignedRole.meta) || {};
    // Ensure the assigned role carries vendor admin privileges for the primary vendor user
    const metaNeedsUpdate = !vendorRoleMeta.vendorAdmin || vendorRoleMeta.vendorId !== vendor.id;
    if (metaNeedsUpdate) {
      vendorRoleMeta.vendorAdmin = true;
      vendorRoleMeta.vendorId = vendor.id;
      await updateOne(
        rolesCollection,
        { id: assignedRole.id },
        {
          meta: JSON.stringify(vendorRoleMeta),
          updated_at: new Date()
        }
      );
    }
  } else {
    vendorRoleMeta = getVendorRoleMeta(vendorData.modules || vendorData.permissions || null);
    vendorRoleMeta.vendorAdmin = true;
    vendorRoleMeta.vendorId = vendor.id;

    assignedRole = {
      id: uuidv4(),
      name: `VENDOR_ADMIN_${vendor.id}`.slice(0, 60),
      scope_type: 'CLIENT_DEFINED',
      description: `Vendor admin role for ${vendor.name}`,
      status: 'Active',
      meta: JSON.stringify(vendorRoleMeta),
      created_at: new Date(),
      updated_at: new Date()
    };
    await insertOne(rolesCollection, assignedRole);
  }
  
  // Create user
  const user = {
    id: uuidv4(),
    username: generatedUsername,
    name: contactName || vendorData.name,
    email: userEmail,
    phone_number: userPhone,
    password_hash: passwordHash,
    user_type: 'VENDOR_USER',
    vendor_id: vendor.id,
    client_id: null,
    parent_user_id: null,
    status: 'active',
    token_version: 1,
    failed_login_attempts: 0,
    locked_until: null,
    created_at: new Date(),
    updated_at: new Date()
  };
  
  await insertOne(usersCollection, user);
  
  // Assign VENDOR_USER role
  await insertOne(userRolesCollection, {
    id: uuidv4(),
    user_id: user.id,
    role_id: assignedRole.id,
    client_id: null,
    vendor_id: vendor.id,
    assigned_at: new Date(),
    created_at: new Date()
  });
  
  const createdUser = {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    phoneNumber: user.phone_number,
    role: assignedRole.name,
    permissions: vendorRoleMeta?.permissions || {},
    password: generatedPassword
  };
  
  // Vendors use the admin's tenantId (database name) for login
  // This allows the same vendor entity to exist in multiple admin databases
  // When vendor logs in, they use the admin's tenantId to access the correct database
  
  // Return only the submitted fields plus the generated IDs
  return {
    message: 'Vendor created successfully',
    organizationId: organizationIdResolved,
    vendorId: vendor.id,
    userId: user.id,
    vendor: {
      name: vendor.name,
      email: vendor.email,
      phoneNumber: vendor.phone_number,
      contactName,
      roleId: assignedRole.id
    },
    user: {
      name: user.name,
      username: user.username,
      email: user.email,
      phoneNumber: user.phone_number
    }
  };
}

/**
 * Get vendor-specific role meta (permissions structure)
 */
function getVendorRoleMeta(modulesConfig = null) {
  return buildVendorRoleMeta(modulesConfig);
}

/**
 * Get all vendors for an organization
 */
export async function getVendors(organizationId) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  const usersCollection = await getUsersCollection(organizationIdResolved);
  const vendors = await find(vendorsCollection, {});

  const result = [];
  for (const vendor of vendors) {
    // Primary vendor admin user has no parent_user_id
    const vendorAdmin =
      (await findOne(usersCollection, { vendor_id: vendor.id, parent_user_id: null })) ||
      (await findOne(usersCollection, { vendor_id: vendor.id }));

    result.push({
      vendorId: vendor.id,
      vendorName: vendor.name,
      vendorEmail: vendor.email,
      vendorPhoneNumber: vendor.phone_number,
      vendorStatus: vendor.status,
      organizationId: organizationIdResolved,
      userId: vendorAdmin?.id || null,
      username: vendorAdmin?.username || null,
      userEmail: vendorAdmin?.email || null,
      userPhoneNumber: vendorAdmin?.phone_number || null,
      createdAt: vendor.created_at,
      updatedAt: vendor.updated_at
    });
  }

  return result;
}

/**
 * Get vendor by ID
 */
export async function getVendorById(organizationId, vendorId) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  const vendor = await findOne(vendorsCollection, { id: vendorId });
  return vendor;
}

/**
 * Update vendor
 */
export async function updateVendor(organizationId, vendorId, updateData) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  
  const updateFields = {
    updated_at: new Date()
  };
  
  if (updateData.name) updateFields.name = updateData.name;
  if (updateData.email) updateFields.email = updateData.email;
  if (updateData.phoneNumber) updateFields.phone_number = updateData.phoneNumber;
  if (updateData.status) updateFields.status = updateData.status;
  
  await updateOne(vendorsCollection, { id: vendorId }, updateFields);
  return await getVendorById(organizationId, vendorId);
}

/**
 * Delete vendor
 */
export async function deleteVendor(organizationId, vendorId) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  
  // Note: This will cascade delete related records due to foreign key constraints
  const vendor = await findOne(vendorsCollection, { id: vendorId });
  if (!vendor) {
    throw new Error('Vendor not found');
  }
  
  // For now, we'll just mark as deleted (soft delete)
  await updateOne(vendorsCollection, { id: vendorId }, {
    status: 'deleted',
    updated_at: new Date()
  });
  
  return { message: 'Vendor deleted successfully' };
}

async function verifyVendorManagementAccess(tenantId, vendorId, requester, collections) {
  if (!requester) {
    throw new Error('Authentication required');
  }

  if (requester.tenantId !== tenantId && requester.tenantId !== 'superadmin') {
    throw new Error('Tenant mismatch for vendor management');
  }

  const hasOrgLevelAccess = (requester.roles || []).some(role =>
    ['SUPER_ADMIN', 'ADMIN'].includes(role.name)
  ) || requester.role === 'SUPER_ADMIN';

  if (requester.tenantId === 'superadmin' || hasOrgLevelAccess) {
    return null;
  }

  if (requester.userType !== 'VENDOR_USER') {
    throw new Error('Vendor credentials required');
  }

  const requesterRecord = await findOne(collections.usersCollection, { id: requester.id });
  if (!requesterRecord || requesterRecord.vendor_id !== vendorId) {
    throw new Error('Vendor access denied');
  }

  if (requesterRecord.parent_user_id) {
    throw new Error('Only primary vendor accounts can manage sub users');
  }

  const assignments = await find(collections.userRolesCollection, { user_id: requester.id });
  let hasAdminRole = false;

  for (const assignment of assignments) {
    const role = await findOne(collections.rolesCollection, { id: assignment.role_id });
    if (roleHasVendorAdminAccess(role, vendorId)) {
      hasAdminRole = true;
      break;
    }
  }

  if (!hasAdminRole) {
    throw new Error('Vendor admin role required');
  }

  return requesterRecord;
}

async function verifyVendorAdminOnly(tenantId, vendorId, requester, collections) {
  if (!requester || requester.userType !== 'VENDOR_USER') {
    throw new Error('Vendor admin credentials required');
  }

  if (requester.tenantId !== tenantId) {
    throw new Error('Tenant mismatch for vendor management');
  }

  const requesterRecord = await findOne(collections.usersCollection, { id: requester.id });
  if (!requesterRecord || requesterRecord.vendor_id !== vendorId) {
    throw new Error('Vendor access denied');
  }

  if (requesterRecord.parent_user_id) {
    throw new Error('Only primary vendor accounts can manage vendor roles');
  }

  const assignments = await find(collections.userRolesCollection, { user_id: requester.id });
  for (const assignment of assignments) {
    const role = await findOne(collections.rolesCollection, { id: assignment.role_id });
    if (roleHasVendorAdminAccess(role, vendorId)) {
      return requesterRecord;
    }
  }

  throw new Error('Vendor admin role required');
}

/**
 * Create vendor sub user with custom module permissions
 */
export async function createVendorSubUser(organizationId, vendorId, payload, requester) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  const vendor = await getVendorByTenant(vendorsCollection, vendorId);

  const usersCollection = await getUsersCollection(organizationIdResolved);
  const rolesCollection = await getRolesCollection(organizationIdResolved);
  const userRolesCollection = await getUserRolesCollection(organizationIdResolved);

  // For access validation, we still need tenantId (can be shared across orgs)
  const tenantIdForAuth = await resolveTenantId(organizationId);
  await verifyVendorManagementAccess(tenantIdForAuth, vendorId, requester, {
    usersCollection,
    rolesCollection,
    userRolesCollection
  });

  const existingUser = await findOne(usersCollection, { email: payload.email });
  if (existingUser) {
    throw new Error('User already exists with this email');
  }

  const password = payload.password || generateVendorPassword();
  const passwordHash = await bcrypt.hash(password, 10);

  let roleId;
  let roleName;
  let roleMeta = {};
  
  // If roleId is provided, use existing role; otherwise create new role
  if (payload.roleId) {
    const existingRole = await findOne(rolesCollection, { id: payload.roleId });
    if (!existingRole) {
      throw new Error('Role not found with the provided roleId');
    }
    roleId = existingRole.id;
    roleName = existingRole.name;
    roleMeta = parseRoleMeta(existingRole.meta) || {};
  } else {
    // Auto-create role if roleId not provided
    roleId = uuidv4();
    const permissionsInput = payload.permissions || payload.modules || null;
    roleMeta = getVendorRoleMeta(permissionsInput);
    roleMeta.vendorId = vendor.id;
    roleMeta.vendorAdmin = false;
    roleName = `VENDOR_SUB_${vendorId}_${Date.now()}`.slice(0, 60);

    await insertOne(rolesCollection, {
      id: roleId,
      name: roleName,
      scope_type: 'CLIENT_DEFINED',
      description: `Custom vendor permissions for ${vendor.name}`,
      status: 'Active',
      meta: JSON.stringify(roleMeta),
      created_at: new Date(),
      updated_at: new Date()
    });
  }

  const username = payload.username || generateVendorUsername(payload.name || payload.email);

  const parentUserId = requester.userType === 'VENDOR_USER' ? requester.id : null;

  const user = {
    id: uuidv4(),
    username,
    name: payload.name,
    email: payload.email,
    phone_number: payload.phoneNumber || null,
    password_hash: passwordHash,
    user_type: 'VENDOR_USER',
    vendor_id: vendor.id,
    client_id: null,
    parent_user_id: parentUserId,
    status: 'active',
    token_version: 1,
    failed_login_attempts: 0,
    locked_until: null,
    created_at: new Date(),
    updated_at: new Date()
  };

  await insertOne(usersCollection, user);

  await insertOne(userRolesCollection, {
    id: uuidv4(),
    user_id: user.id,
    role_id: roleId,
    client_id: null,
    vendor_id: vendor.id,
    assigned_at: new Date(),
    created_at: new Date()
  });

  return {
    message: 'Vendor sub user created successfully',
    vendorId: vendor.id,
    organizationId: organizationIdResolved,
    userId: user.id,
    vendor: {
      name: vendor.name,
      email: vendor.email,
      phoneNumber: vendor.phone_number,
      contactName: vendor.contact_name || null
    },
    user: {
      name: user.name,
      email: user.email,
      phoneNumber: user.phone_number,
      username: user.username,
      roleId,
      roleName
    }
  };
}

export async function createVendorRole(organizationId, vendorId, payload, requester) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const [rolesCollection, usersCollection, userRolesCollection, vendorsCollection] = await Promise.all([
    getRolesCollection(organizationIdResolved),
    getUsersCollection(organizationIdResolved),
    getUserRolesCollection(organizationIdResolved),
    getVendorsCollection(organizationIdResolved)
  ]);

  await getVendorByTenant(vendorsCollection, vendorId);
  const tenantIdForAuth = await resolveTenantId(organizationId);
  await verifyVendorAdminOnly(tenantIdForAuth, vendorId, requester, {
    usersCollection,
    rolesCollection,
    userRolesCollection
  });

  const roleDocument = {
    id: uuidv4(),
    name: payload.roleName,
    scope_type: 'CLIENT_DEFINED',
    description: `Vendor role ${payload.roleName} for vendor ${vendorId}`,
    status: payload.status || 'Active',
    meta: JSON.stringify({
      permissions: payload.permissions || {},
      dashboardVisibility: payload.dashboardVisibility || {},
      flowFeatures: payload.flowFeatures || [],
      dataAccess: payload.dataAccess || {},
      vendorId,
      vendorAdmin: !!payload.vendorAdmin
    }),
    created_at: new Date(),
    updated_at: new Date()
  };

  await insertOne(rolesCollection, roleDocument);

  return {
    message: 'Vendor role created successfully',
    role: {
      id: roleDocument.id,
      name: roleDocument.name,
      status: roleDocument.status,
      organizationId: organizationIdResolved,
      vendorId,
      meta: JSON.parse(roleDocument.meta)
    }
  };
}

/**
 * List all vendor users with their permissions
 */
export async function listVendorUsers(organizationId, vendorId, requester) {
  const organizationIdResolved = await resolveOrganizationId(organizationId);
  const vendorsCollection = await getVendorsCollection(organizationIdResolved);
  await getVendorByTenant(vendorsCollection, vendorId);

  const usersCollection = await getUsersCollection(organizationIdResolved);
  const rolesCollection = await getRolesCollection(organizationIdResolved);
  const userRolesCollection = await getUserRolesCollection(organizationIdResolved);

  // For access validation, we still need tenantId (can be shared across orgs)
  const tenantIdForAuth = await resolveTenantId(organizationId);
  await verifyVendorManagementAccess(tenantIdForAuth, vendorId, requester, {
    usersCollection,
    rolesCollection,
    userRolesCollection
  });

  const vendorUsers = await find(usersCollection, { vendor_id: vendorId });
  const result = [];

  for (const vendorUser of vendorUsers) {
    const userRoleLinks = await find(userRolesCollection, { user_id: vendorUser.id });
    let roleInfo = null;
    if (userRoleLinks.length > 0) {
      const role = await findOne(rolesCollection, { id: userRoleLinks[0].role_id });
      if (role) {
        const meta = parseRoleMeta(role.meta);
        roleInfo = {
          id: role.id,
          name: role.name,
          permissions: meta.permissions || {},
          modules: meta.permissions || {}
        };
      }
    }

    result.push({
      id: vendorUser.id,
      name: vendorUser.name,
      email: vendorUser.email,
      phoneNumber: vendorUser.phone_number,
      username: vendorUser.username,
      status: vendorUser.status,
      isPrimary: !vendorUser.parent_user_id,
      role: roleInfo ? roleInfo.name : null,
      permissions: roleInfo ? roleInfo.permissions : {},
      modules: roleInfo ? roleInfo.modules : {}
    });
  }

  return result;
}

function generateVendorUsername(name) {
  const base = (name || 'vendor').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'vendor';
  const suffix = Math.random().toString(36).slice(-4);
  return `${base}${suffix}`.slice(0, 20);
}

function generateVendorPassword() {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%';
  let password = '';
  for (let i = 0; i < 12; i++) {
    password += charset.charAt(Math.floor(Math.random() * charset.length));
  }
  return password;
}

