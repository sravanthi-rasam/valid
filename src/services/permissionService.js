import { getUsersCollection, getRolesCollection, getUserRolesCollection } from '../db/index.js';
import { findOne, find } from '../db/mysql.js';
import { getRedisClient } from '../redis/index.js';

// In-memory cache as fallback (if Redis is not available)
const permissionCache = new Map();
const PERMISSION_CACHE_TTL = 300000; // 5 minutes

/**
 * Get formatted user permissions (Redis first, then in-memory cache, then DB)
 */
export async function getUserPermissionsFormatted(userId, organizationId, tokenVersion) {
  // organizationId is used for database operations (UUID)
  // For cache keys, we use organizationId to ensure uniqueness per organization
  const cacheKey = `perm:${organizationId}:${userId}:${tokenVersion}`;
  const redisClient = await getRedisClient();
  
  // Try Redis first
  if (redisClient && redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      // Redis error, fall through to in-memory cache or DB
      console.warn('Redis get error for permissions, falling back:', error.message);
    }
  }
  
  // Try in-memory cache (fallback if Redis unavailable)
  const cached = permissionCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp) < PERMISSION_CACHE_TTL) {
    return cached.data;
  }
  
  // Fetch from DB - use organizationId (UUID) for database operations
  const permissions = await fetchPermissionsFormattedFromDB(userId, organizationId);
  
  // Store in Redis if available (no TTL - persists until logout)
  if (redisClient && redisClient.isOpen) {
    try {
      await redisClient.set(cacheKey, JSON.stringify(permissions));
    } catch (error) {
      // Ignore Redis set errors, fall back to in-memory cache
    }
  }
  
  // Also cache in memory (as fallback)
  permissionCache.set(cacheKey, {
    data: permissions,
    timestamp: Date.now()
  });
  
  return permissions;
}

/**
 * Fetch permissions from database
 */
async function fetchPermissionsFormattedFromDB(userId, organizationId) {
  // Use organizationId (UUID) for database operations
  const usersCollection = await getUsersCollection(organizationId);
  const rolesCollection = await getRolesCollection(organizationId);
  const userRolesCollection = await getUserRolesCollection(organizationId);
  
  // Get user (userId is now a UUID string, tenant is determined by database)
  const user = await findOne(usersCollection, { id: userId });
  if (!user) {
    // User not found, return default permissions instead of null
    return {
      permissions: {},
      dashboardVisibility: {},
      flowFeatures: {},
      dataAccess: {}
    };
  }
  
  // Get user roles (MySQL returns snake_case column names)
  const userRoleDocs = await find(userRolesCollection, {
    user_id: userId.toString()
  });
  
  if (userRoleDocs.length === 0) {
    return {
      permissions: {},
      dashboardVisibility: {},
      flowFeatures: {},
      dataAccess: {}
    };
  }
  
  // Get primary role (first role) - tenant is determined by database
  const primaryRoleId = userRoleDocs[0].role_id; // UUID string (MySQL returns snake_case)
  const primaryRole = await findOne(rolesCollection, { id: primaryRoleId });
  
  if (!primaryRole || !primaryRole.meta) {
    return {
      permissions: {},
      dashboardVisibility: {},
      flowFeatures: {},
      dataAccess: {}
    };
  }
  
  // Parse meta if it's a JSON string
  const meta = typeof primaryRole.meta === 'string' 
    ? JSON.parse(primaryRole.meta) 
    : primaryRole.meta;
  
  // Return formatted permissions from role meta
  return {
    permissions: meta.permissions || {},
    dashboardVisibility: meta.dashboardVisibility || {},
    flowFeatures: meta.flowFeatures || {},
    dataAccess: meta.dataAccess || {}
  };
}

/**
 * Clear permission cache for a user
 */
export function clearPermissionCache(userId, tenantId) {
  const keysToDelete = [];
  for (const key of permissionCache.keys()) {
    if (key.includes(`${tenantId}:${userId}:`)) {
      keysToDelete.push(key);
    }
  }
  keysToDelete.forEach(key => permissionCache.delete(key));
}

/**
 * Clear all permission cache for a tenant
 */
export function clearAllPermissionCache(tenantId) {
  const keysToDelete = [];
  for (const key of permissionCache.keys()) {
    if (key.includes(`perm:${tenantId}:`)) {
      keysToDelete.push(key);
    }
  }
  keysToDelete.forEach(key => permissionCache.delete(key));
}
