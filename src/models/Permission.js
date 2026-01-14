/**
 * Permission Model
 * MongoDB schema for permissions collection
 */

export const PermissionSchema = {
  _id: null, // MongoDB ObjectId
  code: String,
  description: String,
  createdAt: Date,
};

/**
 * Create indexes for permissions collection
 */
export async function createPermissionIndexes(collection) {
  await collection.createIndex({ code: 1 }, { unique: true });
}

