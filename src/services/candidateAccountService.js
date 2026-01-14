import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcrypt';
import { findOne, insertOne, updateOne } from '../db/mysql.js';

export const DEFAULT_CANDIDATE_PASSWORD = 'Admin@123';

/**
 * Ensure candidate login exists in candidatelogin table (superadmin DB only)
 * @param {Object} candidateLoginCollection - Collection reference
 * @param {Object} candidateData - Candidate data
 * @param {string} password - Optional password (if not provided, uses default)
 */
export async function ensureCandidateLogin(candidateLoginCollection, candidateData, password = null) {
  const existingLogin = await findOne(candidateLoginCollection, { email: candidateData.email });

  if (!existingLogin) {
    const passwordToUse = password || DEFAULT_CANDIDATE_PASSWORD;
    const passwordHash = await bcrypt.hash(passwordToUse, 10);
    const now = new Date();
    const loginRecord = {
      id: uuidv4(),
      candidate_id: candidateData.id,
      email: candidateData.email,
      password_hash: passwordHash,
      status: 'active',
      token_version: 1,
      failed_login_attempts: 0,
      locked_until: null,
      created_at: now,
      updated_at: now
    };

    await insertOne(candidateLoginCollection, loginRecord);
    return loginRecord;
  }

  // Update candidate_id if it changed, or password if provided
  const updates = {};
  if (existingLogin.candidate_id !== candidateData.id) {
    updates.candidate_id = candidateData.id;
  }
  
  if (password) {
    updates.password_hash = await bcrypt.hash(password, 10);
  }

  if (Object.keys(updates).length > 0) {
    updates.updated_at = new Date();
    await updateOne(candidateLoginCollection, { id: existingLogin.id }, { $set: updates });
    return { ...existingLogin, ...updates };
  }

  return existingLogin;
}

/**
 * Ensure candidate user exists in users table (for organization candidates)
 * This is used when candidates are added to jobs within an organization
 */
export async function ensureCandidateUser(usersCollection, candidateData, options = {}) {
  const vendorId = options.vendorId || null;
  const clientId = options.clientId || candidateData.client_id || null;

  const existingUser = await findOne(usersCollection, { email: candidateData.email });

  if (!existingUser) {
    const passwordHash = await bcrypt.hash(DEFAULT_CANDIDATE_PASSWORD, 10);
    const now = new Date();
    const userRecord = {
      id: uuidv4(),
      username: candidateData.email,
      email: candidateData.email,
      password_hash: passwordHash,
      name: candidateData.name,
      phone_number: candidateData.phone_number || null,
      user_type: 'CANDIDATE',
      client_id: clientId,
      vendor_id: vendorId,
      parent_user_id: null,
      status: 'active',
      token_version: 1,
      failed_login_attempts: 0,
      locked_until: null,
      created_at: now,
      updated_at: now
    };

    await insertOne(usersCollection, userRecord);
    return userRecord;
  }

  const updates = {};
  if (existingUser.user_type !== 'CANDIDATE') {
    updates.user_type = 'CANDIDATE';
  }
  if (vendorId && existingUser.vendor_id !== vendorId) {
    updates.vendor_id = vendorId;
  }
  if (clientId && !existingUser.client_id) {
    updates.client_id = clientId;
  }
  if (!existingUser.username) {
    updates.username = existingUser.email;
  }

  if (Object.keys(updates).length > 0) {
    updates.updated_at = new Date();
    await updateOne(usersCollection, { id: existingUser.id }, { $set: updates });
    return { ...existingUser, ...updates };
  }

  return existingUser;
}


