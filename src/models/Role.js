/**
 * Role Model
 * MongoDB schema for roles collection
 */

export const RoleSchema = {
  _id: null, // MongoDB ObjectId
  name: String,
  tenantId: String,
  meta: Object, // JSON object
  createdAt: Date,
  updatedAt: Date,
};

/**
 * Create indexes for roles collection
 */
export async function createRoleIndexes(collection) {
  await collection.createIndex({ name: 1, tenantId: 1 }, { unique: true });
  await collection.createIndex({ tenantId: 1 });
}

