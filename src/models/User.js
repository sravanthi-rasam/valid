/**
 * User Model
 * MongoDB schema for users collection
 */

export const UserSchema = {
  _id: null, // MongoDB ObjectId
  name: String,
  email: String,
  passwordHash: String,
  tenantId: String,
  status: String, // 'active', 'inactive', 'locked'
  tokenVersion: Number,
  failedLoginAttempts: Number,
  lockedUntil: Date,
  createdAt: Date,
  updatedAt: Date,
};

/**
 * Create indexes for users collection
 */
async function safeCreateIndex(collection, keys, options = {}) {
  const name =
    options.name ||
    Object.entries(keys)
      .map(([field, direction]) => `${field}_${direction}`)
      .join('_');

  try {
    const exists = await collection.indexExists(name);
    if (!exists) {
      await collection.createIndex(keys, { ...options, name });
    }
  } catch (error) {
    if (error.code === 26) {
      // Collection doesn't exist yet, create it then add index
      await collection.db.createCollection(collection.collectionName);
      await collection.createIndex(keys, { ...options, name });
      return;
    }
    // Ignore duplicate index errors
    if (error.code === 85 || error.code === 86) {
      return;
    }
    throw error;
  }
}

export async function createUserIndexes(collection) {
  await safeCreateIndex(collection, { email: 1 }, { unique: true, name: 'email_1' });
  await safeCreateIndex(collection, { tenantId: 1 }, { name: 'tenantId_1' });
  await safeCreateIndex(collection, { status: 1 }, { name: 'status_1' });
  await safeCreateIndex(collection, { email: 1, tenantId: 1 }, { name: 'email_1_tenantId_1' });
}

