/**
 * Seed script to create superadmin user
 * Run with: node scripts/seedSuperAdmin.js
 */
import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB, getUsersCollection, getRolesCollection, getUserRolesCollection } from '../src/db/index.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';

const SUPERADMIN_EMAIL = process.env.SUPERADMIN_EMAIL || 'superadmin@admin.com';
const SUPERADMIN_PASSWORD = process.env.SUPERADMIN_PASSWORD || 'SuperAdmin@123';
const SUPERADMIN_NAME = process.env.SUPERADMIN_NAME || 'Super Admin';
const TENANT_ID = 'superadmin';

async function seedSuperAdmin() {
  try {
    console.log('Connecting to database...');
    await connectDB();
    
    const usersCollection = await getUsersCollection();
    const rolesCollection = await getRolesCollection();
    const userRolesCollection = await getUserRolesCollection();
    
    // Check if superadmin user already exists
    const existingUser = await usersCollection.findOne({
      email: SUPERADMIN_EMAIL,
      tenantId: TENANT_ID
    });
    
    if (existingUser) {
      console.log('Superadmin user already exists!');
      console.log(`Email: ${SUPERADMIN_EMAIL}`);
      console.log(`Tenant ID: ${TENANT_ID}`);
      return;
    }
    
    // Get SUPERADMIN role
    const superAdminRole = await rolesCollection.findOne({
      name: 'SUPERADMIN',
      tenantId: TENANT_ID
    });
    
    if (!superAdminRole) {
      throw new Error('SUPERADMIN role not found. Please run the server first to initialize the database.');
    }
    
    console.log('Creating superadmin user...');
    
    // Hash password
    const passwordHash = await bcrypt.hash(SUPERADMIN_PASSWORD, 10);
    
    // Create superadmin user
    const user = {
      name: SUPERADMIN_NAME,
      email: SUPERADMIN_EMAIL,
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
    
    // Assign SUPERADMIN role to user
    await userRolesCollection.insertOne({
      userId: userId,
      roleId: superAdminRole._id.toString(),
      tenantId: TENANT_ID,
      assignedAt: new Date()
    });
    
    console.log('\n✅ Superadmin user created successfully!');
    console.log('\n📋 Login Credentials:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`Email:    ${SUPERADMIN_EMAIL}`);
    console.log(`Password: ${SUPERADMIN_PASSWORD}`);
    console.log(`Tenant:   ${TENANT_ID}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
  } catch (error) {
    console.error('Error seeding superadmin:', error);
    throw error;
  } finally {
    await closeDB();
  }
}

seedSuperAdmin()
  .then(() => {
    console.log('Seed script completed.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Seed script failed:', error);
    process.exit(1);
  });

