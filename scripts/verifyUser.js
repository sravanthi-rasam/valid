/**
 * Verify superadmin user exists and check details
 */
import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB, getUsersCollection, getUserRolesCollection, getRolesCollection } from '../src/db/index.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';

const SUPERADMIN_EMAIL = 'superadmin@admin.com';
const SUPERADMIN_PASSWORD = 'SuperAdmin@123';
const TENANT_ID = 'superadmin';

async function verifyUser() {
  try {
    console.log('Connecting to database...');
    await connectDB();
    
    const usersCollection = await getUsersCollection();
    const rolesCollection = await getRolesCollection();
    const userRolesCollection = await getUserRolesCollection();
    
    // Find user
    const user = await usersCollection.findOne({
      email: SUPERADMIN_EMAIL,
      tenantId: TENANT_ID
    });
    
    if (!user) {
      console.log('❌ User not found!');
      console.log(`Searching for: email=${SUPERADMIN_EMAIL}, tenantId=${TENANT_ID}`);
      
      // List all users
      const allUsers = await usersCollection.find({}).toArray();
      console.log('\nAll users in database:');
      allUsers.forEach(u => {
        console.log(`  - Email: ${u.email}, Tenant: ${u.tenantId}, Status: ${u.status}`);
      });
      return;
    }
    
    console.log('\n✅ User found!');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`ID: ${user._id}`);
    console.log(`Name: ${user.name}`);
    console.log(`Email: ${user.email}`);
    console.log(`Tenant ID: ${user.tenantId}`);
    console.log(`Status: ${user.status}`);
    console.log(`Failed Login Attempts: ${user.failedLoginAttempts || 0}`);
    if (user.lockedUntil) {
      console.log(`Locked Until: ${user.lockedUntil}`);
    }
    
    // Test password
    console.log('\n🔐 Testing password...');
    const passwordMatch = await bcrypt.compare(SUPERADMIN_PASSWORD, user.passwordHash);
    console.log(`Password Match: ${passwordMatch ? '✅ YES' : '❌ NO'}`);
    
    // Check roles
    console.log('\n👤 Checking roles...');
    const userRoles = await userRolesCollection.find({
      userId: user._id.toString()
    }).toArray();
    
    if (userRoles.length === 0) {
      console.log('❌ No roles assigned!');
    } else {
      const roleIds = userRoles.map(ur => new ObjectId(ur.roleId));
      const roles = await rolesCollection.find({
        _id: { $in: roleIds },
        tenantId: TENANT_ID
      }).toArray();
      
      console.log(`✅ Assigned Roles (${roles.length}):`);
      roles.forEach(role => {
        console.log(`  - ${role.name} (${role.tenantId})`);
      });
    }
    
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
  } catch (error) {
    console.error('Error:', error);
    throw error;
  } finally {
    await closeDB();
  }
}

verifyUser()
  .then(() => {
    console.log('Verification completed.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Verification failed:', error);
    process.exit(1);
  });

