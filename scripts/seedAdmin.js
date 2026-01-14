/**
 * Seed script to create ADMIN role and admin user
 * Run with: node scripts/seedAdmin.js
 */
import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB, getUsersCollection, getRolesCollection, getUserRolesCollection } from '../src/db/index.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@admin.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@123';
const ADMIN_NAME = process.env.ADMIN_NAME || 'Admin User';
const TENANT_ID = process.env.ADMIN_TENANT_ID || 'superadmin'; // Can be same tenant or different

/**
 * Create ADMIN role with management permissions (but not tenant/system management)
 */
async function seedAdminRole(rolesCollection) {
  const roleName = 'ADMIN';
  
  // Check if role already exists
  const existingRole = await rolesCollection.findOne({
    name: roleName,
    tenantId: TENANT_ID
  });
  
  if (existingRole) {
    console.log(`Role ${roleName} already exists for tenant ${TENANT_ID}`);
    return existingRole._id;
  }
  
  // Create admin permissions structure (less than SUPERADMIN)
  const adminMeta = {
    permissions: {
      // User Management
      'users.create': true,
      'users.read': true,
      'users.update': true,
      'users.delete': true,
      'users.list': true,
      'users.manage': true,
      
      // Admin Management (can manage other admins)
      'admins.create': true,
      'admins.read': true,
      'admins.update': true,
      'admins.list': true,
      'admins.manage': true,
      
      // Role Management (can view and assign, but not create/delete roles)
      'roles.read': true,
      'roles.list': true,
      'roles.assign': true,
      
      // Permission Management (read only)
      'permissions.read': true,
      'permissions.list': true,
      
      // Course Management
      'courses.create': true,
      'courses.read': true,
      'courses.update': true,
      'courses.delete': true,
      'courses.list': true,
      'courses.manage': true,
      'courses.publish': true,
      
      // Job Management
      'jobs.create': true,
      'jobs.read': true,
      'jobs.update': true,
      'jobs.delete': true,
      'jobs.list': true,
      'jobs.manage': true,
      'jobs.applications.view': true,
      'jobs.applications.manage': true,
      
      // Verification Management
      'verifications.view': true,
      'verifications.approve': true,
      'verifications.reject': true,
      'verifications.manage': true,
      
      // Dashboard Access
      'dashboard.view': true,
      'dashboard.analytics': true,
      'dashboard.reports': true,
      
      // Settings (read and update, but not system-level)
      'settings.read': true,
      'settings.update': true,
      
      // Session Management
      'sessions.view': true,
      'sessions.revoke': true,
      'sessions.manage': true,
    },
    dashboardVisibility: {
      dashboard: true,
      users: true,
      admins: true,
      courses: true,
      jobs: true,
      applications: true,
      verifications: true,
      settings: true,
      analytics: true,
      reports: true,
    },
    flowFeatures: {
      userRegistration: true,
      userLogin: true,
      adminLogin: true,
      courseEnrollment: true,
      jobApplication: true,
      verification: true,
      reporting: true,
      analytics: true,
    },
    dataAccess: {
      allUsers: true,
      allAdmins: true,
      allCourses: true,
      allJobs: true,
      allApplications: true,
      allVerifications: true,
      systemSettings: false, // No system settings access
    }
  };
  
  const role = {
    name: roleName,
    tenantId: TENANT_ID,
    meta: adminMeta,
    createdAt: new Date(),
    updatedAt: new Date()
  };
  
  const result = await rolesCollection.insertOne(role);
  console.log(`Created ${roleName} role for tenant ${TENANT_ID}`);
  return result.insertedId;
}

async function seedAdmin() {
  try {
    console.log('Connecting to database...');
    await connectDB();
    
    const usersCollection = await getUsersCollection();
    const rolesCollection = await getRolesCollection();
    const userRolesCollection = await getUserRolesCollection();
    
    // Create ADMIN role first
    const adminRoleId = await seedAdminRole(rolesCollection);
    
    // Check if admin user already exists
    const existingUser = await usersCollection.findOne({
      email: ADMIN_EMAIL,
      tenantId: TENANT_ID
    });
    
    if (existingUser) {
      console.log('Admin user already exists!');
      console.log(`Email: ${ADMIN_EMAIL}`);
      console.log(`Tenant ID: ${TENANT_ID}`);
      
      // Check if role is assigned
      const existingRole = await userRolesCollection.findOne({
        userId: existingUser._id.toString(),
        roleId: adminRoleId.toString()
      });
      
      if (!existingRole) {
        // Assign role if not already assigned
        await userRolesCollection.insertOne({
          userId: existingUser._id.toString(),
          roleId: adminRoleId.toString(),
          tenantId: TENANT_ID,
          assignedAt: new Date()
        });
        console.log('✅ ADMIN role assigned to existing user');
      }
      return;
    }
    
    console.log('Creating admin user...');
    
    // Hash password
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    
    // Create admin user
    const user = {
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      passwordHash: passwordHash,
      tenantId: TENANT_ID,
      status: 'active',
      tokenVersion: 1,
      failedLoginAttempts: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    const result = await usersCollection.insertOne(user);
    const userId = result.insertedId.toString();
    
    // Assign ADMIN role to user
    await userRolesCollection.insertOne({
      userId: userId,
      roleId: adminRoleId.toString(),
      tenantId: TENANT_ID,
      assignedAt: new Date()
    });
    
    console.log('\n✅ Admin user created successfully!');
    console.log('\n📋 Login Credentials:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`Email:    ${ADMIN_EMAIL}`);
    console.log(`Password: ${ADMIN_PASSWORD}`);
    console.log(`Tenant:   ${TENANT_ID}`);
    console.log(`Role:     ADMIN`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
  } catch (error) {
    console.error('Error seeding admin:', error);
    throw error;
  } finally {
    await closeDB();
  }
}

seedAdmin()
  .then(() => {
    console.log('Seed script completed.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Seed script failed:', error);
    process.exit(1);
  });

