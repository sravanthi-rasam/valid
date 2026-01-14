/**
 * Seed script to create all tenants with separate databases
 * Each organization gets its own database
 * Run with: node scripts/seedAllTenants.js
 */
import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB, getUsersCollection, getRolesCollection, getUserRolesCollection, getDB, createOrganizationDatabase, getOrganizationsCollection } from '../src/db/index.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';
import { createUserIndexes } from '../src/models/User.js';
import { createRoleIndexes } from '../src/models/Role.js';
import { getFullPermissionRoleMeta } from '../src/constants/roleTemplates.js';

// Tenant configurations
const TENANTS = {
  superadmin: {
    email: process.env.SUPERADMIN_EMAIL || 'superadmin@admin.com',
    password: process.env.SUPERADMIN_PASSWORD || 'SuperAdmin@123',
    name: process.env.SUPERADMIN_NAME || 'Super Admin',
    roleName: 'SUPERADMIN',
    organizationId: 'superadmin',
    organizationName: 'Super Admin Organization'
  },
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@organization.com',
    password: process.env.ADMIN_PASSWORD || 'Admin@123',
    name: process.env.ADMIN_NAME || 'Admin User',
    roleName: 'ADMIN',
    organizationId: 'org-admin-001',
    organizationName: 'Admin Organization'
  },
  candidate: {
    email: process.env.CANDIDATE_EMAIL || 'candidate@user.com',
    password: process.env.CANDIDATE_PASSWORD || 'Candidate@123',
    name: process.env.CANDIDATE_NAME || 'Candidate User',
    roleName: 'CANDIDATE',
    organizationId: 'candidate',
    organizationName: 'Candidate Organization'
  }
};

/**
 * Create or get organization
 */
async function createOrganization(organizationsCollection, organizationId, organizationName) {
  const existingOrg = await organizationsCollection.findOne({
    organizationId: organizationId
  });
  
  if (existingOrg) {
    console.log(`  ✓ Organization already exists: ${organizationId}`);
    return existingOrg;
  }
  
  const organization = {
    organizationId: organizationId,
    name: organizationName,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date()
  };
  
  await organizationsCollection.insertOne(organization);
  console.log(`  ✓ Created organization: ${organizationName} (${organizationId})`);
  return organization;
}

/**
 * Initialize database for an organization
 */
async function initializeOrganizationDatabase(organizationId) {
  const db = await createOrganizationDatabase(organizationId);
  
  const usersCollection = db.collection('users');
  const rolesCollection = db.collection('roles');
  const userRolesCollection = db.collection('user_roles');
  const sessionsCollection = db.collection('sessions');
  
  // Create indexes
  await createUserIndexes(usersCollection);
  await createRoleIndexes(rolesCollection);
  await userRolesCollection.createIndex({ userId: 1, roleId: 1 }, { unique: true });
  await userRolesCollection.createIndex({ userId: 1 });
  await userRolesCollection.createIndex({ roleId: 1 });
  
  // Create sessions collection and indexes
  await sessionsCollection.createIndex({ refreshTokenHash: 1 }, { unique: true });
  await sessionsCollection.createIndex({ userId: 1, tenantId: 1 });
  await sessionsCollection.createIndex({ sessionId: 1 });
  await sessionsCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  
  console.log(`  ✓ Initialized database structure for ${organizationId}`);
}

/**
 * Create SUPERADMIN role with all permissions
 */
async function createSuperAdminRole(rolesCollection, organizationId) {
  const roleName = 'SUPERADMIN';
  
  const existingRole = await rolesCollection.findOne({
    name: roleName,
    tenantId: organizationId
  });
  
  if (existingRole) {
    console.log(`  ✓ ${roleName} role already exists`);
    return existingRole._id;
  }
  
  const superAdminMeta = getFullPermissionRoleMeta();
  
  const role = {
    name: roleName,
    tenantId: organizationId,
    meta: superAdminMeta,
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  };
  
  const result = await rolesCollection.insertOne(role);
  console.log(`  ✓ Created ${roleName} role`);
  return result.insertedId;
}

/**
 * Create ADMIN role with management permissions
 */
async function createAdminRole(rolesCollection, organizationId) {
  const roleName = 'ADMIN';
  
  const existingRole = await rolesCollection.findOne({
    name: roleName,
    tenantId: organizationId
  });
  
  if (existingRole) {
    console.log(`  ✓ ${roleName} role already exists`);
    return existingRole._id;
  }
  
  const adminMeta = getFullPermissionRoleMeta();
  
  const role = {
    name: roleName,
    tenantId: organizationId,
    meta: adminMeta,
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  };
  
  const result = await rolesCollection.insertOne(role);
  console.log(`  ✓ Created ${roleName} role`);
  return result.insertedId;
}

// Candidates don't have roles or permissions - they only have tenant ID

/**
 * Create user for an organization
 * @param {boolean} assignRole - Whether to assign a role (false for candidates)
 */
async function createUser(usersCollection, userRolesCollection, organizationId, config, roleId = null, assignRole = true) {
  const existingUser = await usersCollection.findOne({
    email: config.email,
    tenantId: organizationId
  });
  
  if (existingUser) {
    console.log(`  ✓ User already exists: ${config.email}`);
    
    if (assignRole && roleId) {
      const existingRole = await userRolesCollection.findOne({
        userId: existingUser._id.toString(),
        roleId: roleId.toString()
      });
      
      if (!existingRole) {
        await userRolesCollection.insertOne({
          userId: existingUser._id.toString(),
          roleId: roleId.toString(),
          tenantId: organizationId,
          assignedAt: new Date()
        });
        console.log(`  ✓ Assigned ${config.roleName} role to existing user`);
      }
    }
    return existingUser;
  }
  
  const passwordHash = await bcrypt.hash(config.password, 10);
  
  const user = {
    name: config.name,
    email: config.email,
    passwordHash: passwordHash,
    tenantId: organizationId,
    status: 'active',
    tokenVersion: 1,
    failedLoginAttempts: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  };
  
  const result = await usersCollection.insertOne(user);
  const userId = result.insertedId.toString();
  
  // Only assign role if assignRole is true and roleId is provided
  if (assignRole && roleId) {
    await userRolesCollection.insertOne({
      userId: userId,
      roleId: roleId.toString(),
      tenantId: organizationId,
      assignedAt: new Date()
    });
    console.log(`  ✓ Created user: ${config.email} with role ${config.roleName}`);
  } else {
    console.log(`  ✓ Created user: ${config.email} (no role assigned)`);
  }
  
  return user;
}

async function seedAllTenants() {
  try {
    console.log('Connecting to database...');
    await connectDB();
    
    // Create organizations collection in main database
    const organizationsCollection = await getOrganizationsCollection();
    await organizationsCollection.createIndex({ organizationId: 1 }, { unique: true });
    
    console.log('\n🌱 Seeding all tenants with separate databases...\n');
    
    // Seed superadmin tenant
    console.log('📦 Tenant: superadmin');
    await createOrganization(organizationsCollection, TENANTS.superadmin.organizationId, TENANTS.superadmin.organizationName);
    await initializeOrganizationDatabase(TENANTS.superadmin.organizationId);
    const superAdminUsersCollection = await getUsersCollection(TENANTS.superadmin.organizationId);
    const superAdminRolesCollection = await getRolesCollection(TENANTS.superadmin.organizationId);
    const superAdminUserRolesCollection = await getUserRolesCollection(TENANTS.superadmin.organizationId);
    const superAdminRoleId = await createSuperAdminRole(superAdminRolesCollection, TENANTS.superadmin.organizationId);
    await createUser(superAdminUsersCollection, superAdminUserRolesCollection, TENANTS.superadmin.organizationId, TENANTS.superadmin, superAdminRoleId);
    
    // Seed admin tenant
    console.log('\n📦 Tenant: admin');
    await createOrganization(organizationsCollection, TENANTS.admin.organizationId, TENANTS.admin.organizationName);
    await initializeOrganizationDatabase(TENANTS.admin.organizationId);
    const adminUsersCollection = await getUsersCollection(TENANTS.admin.organizationId);
    const adminRolesCollection = await getRolesCollection(TENANTS.admin.organizationId);
    const adminUserRolesCollection = await getUserRolesCollection(TENANTS.admin.organizationId);
    const adminRoleId = await createAdminRole(adminRolesCollection, TENANTS.admin.organizationId);
    await createUser(adminUsersCollection, adminUserRolesCollection, TENANTS.admin.organizationId, TENANTS.admin, adminRoleId);
    
    // Seed candidate tenant (NO ROLES OR PERMISSIONS - only tenant ID)
    console.log('\n📦 Tenant: candidate');
    await createOrganization(organizationsCollection, TENANTS.candidate.organizationId, TENANTS.candidate.organizationName);
    await initializeOrganizationDatabase(TENANTS.candidate.organizationId);
    const candidateUsersCollection = await getUsersCollection(TENANTS.candidate.organizationId);
    const candidateUserRolesCollection = await getUserRolesCollection(TENANTS.candidate.organizationId);
    // Candidates have NO roles - they only have tenant ID
    await createUser(candidateUsersCollection, candidateUserRolesCollection, TENANTS.candidate.organizationId, TENANTS.candidate, null, false);
    
    console.log('\n✅ All tenants and databases seeded successfully!\n');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📋 Login Credentials:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('\n1. SUPERADMIN Tenant:');
    console.log(`   Email:          ${TENANTS.superadmin.email}`);
    console.log(`   Password:       ${TENANTS.superadmin.password}`);
    console.log(`   Organization:   ${TENANTS.superadmin.organizationId}`);
    console.log(`   Database:       auth_db_${TENANTS.superadmin.organizationId}`);
    console.log(`   Role:           ${TENANTS.superadmin.roleName}`);
    console.log('\n2. ADMIN Tenant:');
    console.log(`   Email:          ${TENANTS.admin.email}`);
    console.log(`   Password:       ${TENANTS.admin.password}`);
    console.log(`   Organization:   ${TENANTS.admin.organizationId}`);
    console.log(`   Database:       auth_db_${TENANTS.admin.organizationId}`);
    console.log(`   Role:           ${TENANTS.admin.roleName}`);
    console.log('\n3. CANDIDATE Tenant:');
    console.log(`   Email:          ${TENANTS.candidate.email}`);
    console.log(`   Password:       ${TENANTS.candidate.password}`);
    console.log(`   Organization:   ${TENANTS.candidate.organizationId}`);
    console.log(`   Database:       auth_db_${TENANTS.candidate.organizationId}`);
    console.log(`   Role:           NONE (No roles or permissions - only tenant ID)`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
  } catch (error) {
    console.error('Error seeding tenants:', error);
    throw error;
  } finally {
    await closeDB();
  }
}

seedAllTenants()
  .then(() => {
    console.log('Seed script completed.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Seed script failed:', error);
    process.exit(1);
  });
