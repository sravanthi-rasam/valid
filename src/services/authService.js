import { getUsersCollection, getUserRolesCollection, getRolesCollection, getOrganizationsCollection, getCandidateLoginCollection, getCandidatesCollection } from '../db/index.js';
import { findOne, insertOne, updateOne, find } from '../db/mysql.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { createSession, getSessionBySessionId, revokeSessionBySessionId, sessionStore } from './sessionService.js';
import { getUserPermissionsFormatted } from './permissionService.js';
import { getRedisClient } from '../redis/index.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Signup - Create new user
 */
export async function signup(name, email, password, tenantId) {
  const usersCollection = await getUsersCollection(tenantId);
  
  // Check if user already exists (tenant is determined by database, so no tenantId in query)
  const existingUser = await findOne(usersCollection, {
    email: email
  });
  
  if (existingUser) {
    throw new Error('User already exists with this email');
  }
  
  // Hash password
  const passwordHash = await bcrypt.hash(password, 10);
  
  // Create user (using snake_case column names to match database)
  const user = {
    name: name,
    email: email,
    password_hash: passwordHash,
    status: 'active',
    token_version: 1,
    failed_login_attempts: 0,
    created_at: new Date(),
    updated_at: new Date()
  };
  
  const result = await insertOne(usersCollection, user);
  
  return {
    id: result.insertId, // UUID string
    name: user.name,
    email: user.email,
    tenantId: tenantId
  };
}

/**
 * Authenticate user and create session
 * Since tenantId can be shared across multiple organizations, we need to:
 * 1. Find all organizations with the given tenantId
 * 2. Search for the user in each organization's database
 * 3. Use the organizationId where the user is found
 */
export async function login(username, password, tenantId, deviceInfo, options = {}) {
  console.log(`[Login] Attempting login for email: ${username}, tenantId: ${tenantId} (database name)`);
  
  // tenantId is the database name - use it directly
  // Special handling for superadmin and candidate logins
  if (tenantId === 'superadmin') {
    console.log(`[Login Debug] Superadmin login - using superadmin database directly`);
    try {
      // Check if this is a candidate login
      if (options.allowedUserTypes && options.allowedUserTypes.includes('CANDIDATE')) {
        const candidateLoginCollection = await getCandidateLoginCollection();
        const candidateLogin = await findOne(candidateLoginCollection, { email: username });
        
        if (!candidateLogin) {
          console.log(`[Login Debug] ❌ Candidate login not found: ${username}`);
          throw new Error('Invalid credentials');
        }
        
        // Get candidate record to build user-like object
        const candidatesCollection = await getCandidatesCollection('superadmin');
        const candidate = await findOne(candidatesCollection, { id: candidateLogin.candidate_id });
        
        if (!candidate) {
          console.log(`[Login Debug] ❌ Candidate record not found for login: ${username}`);
          throw new Error('Invalid credentials');
        }
        
        // Check if candidate is registered
        if (!candidate.is_registered) {
          console.log(`[Login Debug] ❌ Candidate not registered: ${username}`);
          throw new Error('Candidate not registered. Please complete registration first.');
        }
        
        // Build user-like object from candidate login
        const user = {
          id: candidate.id,
          email: candidate.email,
          name: candidate.name,
          password_hash: candidateLogin.password_hash,
          status: candidateLogin.status,
          token_version: candidateLogin.token_version || 1,
          failed_login_attempts: candidateLogin.failed_login_attempts || 0,
          locked_until: candidateLogin.locked_until,
          user_type: 'CANDIDATE'
        };
        
        console.log(`[Login Debug] ✅ Candidate login found in superadmin database`);
        return await proceedWithCandidateLogin(user, candidateLogin, 'superadmin', password, deviceInfo);
      }
      
      // Regular superadmin user login
      const usersCollection = await getUsersCollection('superadmin');
      const user = await findOne(usersCollection, { email: username });
      
      if (options.allowedUserTypes && options.allowedUserTypes.length > 0) {
        const userType = user?.user_type || user?.userType;
        if (!options.allowedUserTypes.includes(userType)) {
          throw new Error('Invalid credentials');
        }
      }
      
      if (!user) {
        console.log(`[Login Debug] ❌ User not found in superadmin database: ${username}`);
        throw new Error('Invalid credentials');
      }
      
      console.log(`[Login Debug] ✅ User found in superadmin database`);
      // For superadmin, use "superadmin" as both organizationId and tenantId
      return await proceedWithLogin(user, 'superadmin', 'superadmin', password, deviceInfo);
    } catch (error) {
      console.error(`[Login Debug] Error in superadmin login:`, error.message);
      throw new Error('Invalid credentials');
    }
  }
  
  // For regular admins: tenantId is the database name - use it directly
  // No need to look up organizations - tenantId IS the database name
  console.log(`[Login Debug] Admin login - using tenantId "${tenantId}" as database name`);
  
  try {
    // Use tenantId directly as database name
    const { getDBByTenantId } = await import('../db/mysql.js');
    const dbPool = await getDBByTenantId(tenantId);
    
    // Create users collection using the database pool directly
    const usersCollection = { pool: dbPool, table: 'users' };
    const user = await findOne(usersCollection, { email: username });
    
    if (!user) {
      console.log(`[Login Debug] ❌ User not found in database "${tenantId}": ${username}`);
      throw new Error('Invalid credentials');
    }
    
    if (options.allowedUserTypes && options.allowedUserTypes.length > 0) {
      const userType = user.user_type || user.userType;
      if (!options.allowedUserTypes.includes(userType)) {
        throw new Error('Invalid credentials');
      }
    }
    
    console.log(`[Login Debug] ✅ User found in database "${tenantId}"`);
    
    // Find organizationId from organizations table (for JWT token)
    // Look up organization by tenantId to get organizationId (UUID)
    const organizationsCollection = await getOrganizationsCollection();
    const organization = await findOne(organizationsCollection, { tenantId: tenantId });
    
    let foundOrganizationId = tenantId; // Fallback to tenantId if not found
    if (organization) {
      foundOrganizationId = organization.organizationId;
      console.log(`[Login Debug] Found organization: ${foundOrganizationId} for tenantId: ${tenantId}`);
    } else {
      console.log(`[Login Debug] No organization found for tenantId: ${tenantId}, using tenantId as organizationId`);
    }
    
    // Proceed with login using the found user
    return await proceedWithLogin(user, foundOrganizationId, tenantId, password, deviceInfo);
  } catch (error) {
    console.error(`[Login Debug] Error in admin login for tenantId "${tenantId}":`, error.message);
    console.error(error.stack);
    throw new Error('Invalid credentials');
  }
}

/**
 * Helper function to proceed with candidate login using candidatelogin table
 */
async function proceedWithCandidateLogin(user, candidateLogin, tenantId, password, deviceInfo) {
  const candidateId = user.id;
  const candidateLoginCollection = await getCandidateLoginCollection();
  
  // Check if account is locked
  if (candidateLogin.status === 'locked') {
    if (candidateLogin.locked_until && new Date(candidateLogin.locked_until) > new Date()) {
      throw new Error('Account is locked. Please try again later.');
    } else {
      // Unlock account
      await updateOne(
        candidateLoginCollection,
        { id: candidateLogin.id },
        {
          status: 'active',
          locked_until: null,
          failed_login_attempts: 0,
          updated_at: new Date()
        }
      );
      candidateLogin.status = 'active';
      candidateLogin.locked_until = null;
      candidateLogin.failed_login_attempts = 0;
    }
  }
  
  // Verify password
  if (!candidateLogin.password_hash) {
    console.error('[Login Error] Candidate password_hash is missing:', candidateLogin);
    throw new Error('Invalid credentials');
  }
  
  const passwordMatch = await bcrypt.compare(password, candidateLogin.password_hash);
  
  if (!passwordMatch) {
    // Increment failed attempts
    const newAttempts = (candidateLogin.failed_login_attempts || 0) + 1;
    const maxAttempts = config.security.maxLoginAttempts;
    
    if (newAttempts >= maxAttempts) {
      // Lock account
      const lockoutUntil = new Date();
      lockoutUntil.setSeconds(lockoutUntil.getSeconds() + config.security.lockoutDuration);
      
      await updateOne(
        candidateLoginCollection,
        { id: candidateLogin.id },
        {
          status: 'locked',
          locked_until: lockoutUntil,
          failed_login_attempts: newAttempts,
          updated_at: new Date()
        }
      );
      
      throw new Error('Too many failed login attempts. Account locked.');
    } else {
      await updateOne(
        candidateLoginCollection,
        { id: candidateLogin.id },
        {
          failed_login_attempts: newAttempts,
          updated_at: new Date()
        }
      );
    }
    
    throw new Error('Invalid credentials');
  }
  
  // Reset failed attempts on successful login
  await updateOne(
    candidateLoginCollection,
    { id: candidateLogin.id },
    {
      failed_login_attempts: 0,
      updated_at: new Date()
    }
  );
  
  // Candidates have no roles or permissions
  const roles = [];
  const userPermissions = {
    permissions: {},
    dashboardVisibility: {},
    flowFeatures: {},
    dataAccess: {}
  };
  
  // Generate tokens
  const sessionId = uuidv4();
  const accessToken = generateAccessToken(user, sessionId, roles, userPermissions, tenantId, 'superadmin');
  const refreshToken = generateRefreshToken(user, sessionId, tenantId);
  
  // Create session
  const { expiresAt } = await createSession(
    candidateId.toString(),
    tenantId,
    deviceInfo,
    user,
    roles,
    userPermissions,
    accessToken,
    refreshToken,
    null,
    sessionId
  );
  
  return {
    sessionId: sessionId,
    user: {
      id: candidateId.toString(),
      name: user.name,
      email: user.email,
      tenantId: tenantId,
      organizationId: 'superadmin',
      roles: roles
    },
    accessToken,
    refreshToken,
    expiresAt
  };
}

/**
 * Helper function to proceed with login after user is found
 */
async function proceedWithLogin(user, organizationId, tenantId, password, deviceInfo) {
  // organizationId and tenantId are passed as parameters
  // Get user ID (UUID string)
  const userId = user.id || user._id;
  
  // Get the users collection for the organization where user was found
  const usersCollection = await getUsersCollection(organizationId);
  
  // Check if account is inactive (MySQL returns snake_case column names)
  if (user.status === 'inactive') {
    throw new Error('Account is inactive. Please complete payment to activate your account.');
  }
  
  // Check if account is locked (MySQL returns snake_case column names)
  if (user.status === 'locked') {
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new Error('Account is locked. Please try again later.');
    } else {
      // Unlock account
      await updateOne(
        usersCollection,
        { id: userId },
        {
          status: 'active',
          locked_until: null,
          failed_login_attempts: 0,
          updated_at: new Date()
        }
      );
      user.status = 'active';
      user.locked_until = null;
      user.failed_login_attempts = 0;
    }
  }
  
  // Verify password (MySQL returns snake_case column names)
  if (!user.password_hash) {
    console.error('[Login Error] User password_hash is missing:', user);
    throw new Error('Invalid credentials');
  }
  
  const passwordMatch = await bcrypt.compare(password, user.password_hash);
  
  if (!passwordMatch) {
    // Increment failed attempts (MySQL returns snake_case column names)
    const newAttempts = (user.failed_login_attempts || 0) + 1;
    const maxAttempts = config.security.maxLoginAttempts;
    
    if (newAttempts >= maxAttempts) {
      // Lock account
      const lockoutUntil = new Date();
      lockoutUntil.setSeconds(lockoutUntil.getSeconds() + config.security.lockoutDuration);
      
      await updateOne(
        usersCollection,
        { id: userId },
        {
          status: 'locked',
          locked_until: lockoutUntil,
          failed_login_attempts: newAttempts,
          updated_at: new Date()
        }
      );
      
      throw new Error('Too many failed login attempts. Account locked.');
    } else {
      await updateOne(
        usersCollection,
        { id: userId },
        {
          failed_login_attempts: newAttempts,
          updated_at: new Date()
        }
      );
    }
    
    throw new Error('Invalid credentials');
  }
  
  // Reset failed attempts on successful login
  await updateOne(
    usersCollection,
    { id: userId },
    {
      failed_login_attempts: 0,
      updated_at: new Date()
    }
  );
  
  // Get user roles (needed for JWT token and session storage)
  // Use organizationId for database operations, but tenantId for auth context
  const roles = await getUserRoles(userId.toString(), organizationId);
  const primaryRole = roles[0]?.name || 'user';
  
  // Get user permissions (with null safety) - MySQL returns snake_case column names
  // Use organizationId for database operations
  const userPermissions = await getUserPermissionsFormatted(
    userId.toString(),
    organizationId,
    user.token_version || 1
  ) || {
    permissions: {},
    dashboardVisibility: {},
    flowFeatures: {},
    dataAccess: {}
  };
  
  // Generate stateless JWT tokens first
  // Use tenantId for auth context (can be shared across orgs)
  // Use organizationId for database operations
  const sessionId = uuidv4();
  const accessToken = generateAccessToken(user, sessionId, roles, userPermissions, tenantId, organizationId);
  const refreshToken = generateRefreshToken(user, sessionId, tenantId);
  
  // XSRF token will be generated in the route and passed back, but we'll generate it here for session
  // Actually, XSRF is generated in the route, so we'll need to update the route to pass it
  // For now, we'll create session without XSRF and it will be added in the route
  
  // Create in-memory session with user data, roles, permissions, and tokens
  // Note: XSRF token will be added in the route handler after generation
  // Pass the sessionId so it matches the one in the tokens
  const { expiresAt } = await createSession(
    userId.toString(),
    tenantId, // Use tenantId (can be shared across orgs)
    deviceInfo,
    user, // Store user data in session
    roles, // Store roles in session
    userPermissions, // Store permissions in session
    accessToken, // Store access token
    refreshToken, // Store refresh token
    null, // XSRF token will be set separately in route
    sessionId // Pass the sessionId so it matches the tokens
  );
  
  return {
    sessionId: sessionId,
    user: {
      id: userId.toString(),
      name: user.name,
      email: user.email,
      tenantId: tenantId, // Use tenantId (can be shared across orgs)
      organizationId: organizationId, // Include organizationId for reference
      roles: roles
    },
    accessToken,
    refreshToken,
    expiresAt
  };
}

/**
 * Get user roles from Redis or DB (with fallback)
 */
export async function getUserRoles(userId, organizationId) {
  // organizationId is used for database operations (UUID)
  // For cache keys, we use organizationId to ensure uniqueness per organization
  const redisClient = await getRedisClient();
  const cacheKey = `roles:${organizationId}:${userId}`;
  
  // Try Redis first
  if (redisClient && redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      // Redis error, fall through to DB
      console.warn('Redis get error for roles, falling back to DB:', error.message);
    }
  }
  
  // Fallback to DB - use organizationId (UUID) for database operations
  const userRolesCollection = await getUserRolesCollection(organizationId);
  const rolesCollection = await getRolesCollection(organizationId);
  
  // Get user role IDs (MySQL returns snake_case column names)
  const userRoles = await find(userRolesCollection, {
    user_id: userId
  });
  
  if (userRoles.length === 0) {
    return [];
  }
  
  const roleIds = userRoles.map(ur => ur.role_id); // UUID strings (MySQL returns snake_case)
  
  // Get role details - need to query with IN clause
  const { pool, table } = rolesCollection;
  const connection = await pool.getConnection();
  
  let roles;
  try {
    const placeholders = roleIds.map(() => '?').join(', ');
    // Tenant is determined by database, so no tenantId in query
    const sql = `SELECT * FROM \`${table}\` WHERE id IN (${placeholders})`;
    const [roleRows] = await connection.execute(sql, roleIds);
    
    roles = roleRows.map(role => ({
      id: role.id, // UUID string
      name: role.name,
      meta: role.meta ? (typeof role.meta === 'string' ? JSON.parse(role.meta) : role.meta) : {}
    }));
  } finally {
    connection.release();
  }
  
  // Store in Redis if available (no TTL - persists until logout)
  if (roles && redisClient && redisClient.isOpen) {
    try {
      await redisClient.set(cacheKey, JSON.stringify(roles));
    } catch (error) {
      // Ignore Redis set errors
    }
  }
  
  return roles;
}

/**
 * Generate refresh JWT token (stateless)
 * @param {Object} user - User object
 * @param {string} sessionId - Session ID
 */
export function generateRefreshToken(user, sessionId, tenantId) {
  const userId = user.id || user._id;
  const payload = {
    sub: userId.toString(),
    tenantId: tenantId, // Pass tenantId as parameter
    id: sessionId,
    ver: user.token_version || 1, // MySQL returns snake_case column names
    type: 'refresh' // Distinguish from access token
  };
  
  const expiresIn = typeof config.jwt.refreshTokenExpires === 'number' 
    ? `${config.jwt.refreshTokenExpires}s` 
    : config.jwt.refreshTokenExpires;
  
  return jwt.sign(payload, config.jwt.secret, {
    expiresIn: expiresIn,
    algorithm: 'HS256'
  });
}


export function generateAccessToken(user, sessionId, roles = [], permissions = {}, tenantId, organizationId = null) {
  const primaryRole = roles[0]?.name || 'user';
  const userId = user.id || user._id;
  
  const payload = {
    sub: userId.toString(),           // Subject: User ID
    tenantId: tenantId,                 // Tenant ID: For auth context (can be shared)
    organizationId: organizationId || tenantId, // Organization ID (UUID): For database operations
    id: sessionId,                      // Session ID: Current session identifier
    ver: user.token_version || 1,        // Version: Token version for invalidation (MySQL returns snake_case)
    email: user.email,                  // Email: User email address
    role: primaryRole,                  // Role: User's primary role (Admin, Manager, User, etc.)
    roles: roles.map(r => ({            // Roles: All user roles with details
      id: r.id,
      name: r.name,
      meta: r.meta || {}
    })),
    userType: user.user_type || user.userType || null,
    vendorId: user.vendor_id || user.vendorId || null,
    clientId: user.client_id || user.clientId || null,
    permissions: permissions.permissions || {},              // Permissions: User permissions
    dashboardVisibility: permissions.dashboardVisibility || {}, // Dashboard visibility settings
    flowFeatures: permissions.flowFeatures || {},           // Flow features
    dataAccess: permissions.dataAccess || {}               // Data access settings
  };
  
  const expiresIn = typeof config.jwt.accessTokenExpires === 'number' 
    ? `${config.jwt.accessTokenExpires}s` 
    : config.jwt.accessTokenExpires;
  
  console.log(`[Token Generation] Access token expiration set to: ${config.jwt.accessTokenExpires} seconds (${config.jwt.accessTokenExpires / 60} minutes)`);
  console.log(`[Token Generation] Using expiresIn value: "${expiresIn}"`);
  
  const signedToken = jwt.sign(payload, config.jwt.secret, {
    expiresIn: expiresIn,
    algorithm: 'HS256'
  });
  
  // Decode the signed token to verify expiration was set correctly
  const decoded = jwt.decode(signedToken);
  if (decoded && decoded.exp) {
    const now = Math.floor(Date.now() / 1000);
    const actualExpiration = decoded.exp - now;
    console.log(`[Token Generation] ✅ Token created with expiration: ${actualExpiration} seconds (${Math.floor(actualExpiration / 60)} min ${actualExpiration % 60} sec) at ${new Date(decoded.exp * 1000).toISOString()}`);
  }
  
  return signedToken;
}

export async function getUserInfo(refreshToken, tenantId) {
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, config.jwt.secret, {
      algorithms: ['HS256']
    });
  } catch (error) {
    throw new Error('Invalid refresh token');
  }
  
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid token type');
  }
  
  if (decoded.tenantId !== tenantId) {
    throw new Error('Tenant mismatch');
  }
  
  const usersCollection = await getUsersCollection(tenantId);
  // Tenant is determined by database, so no tenantId in query
  const user = await findOne(usersCollection, {
    id: decoded.sub // UUID string
  });
  
  if (!user) {
    throw new Error('User not found');
  }
  
  const userId = user.id || user._id;
  
  // MySQL returns snake_case column names
  if (user.token_version && decoded.ver && user.token_version !== decoded.ver) {
    throw new Error('Token invalidated');
  }
  
  const roles = await getUserRoles(userId.toString(), tenantId);
  
  const userPermissions = await getUserPermissionsFormatted(
    userId.toString(),
    tenantId,
    user.token_version || 1
  );
  
  return {
    id: userId.toString(),
    name: user.name,
    email: user.email,
    tenantId: tenantId, // Use tenantId parameter, not from user object
    role: roles[0]?.name || 'user',
    roleName: roles[0]?.name || 'user',
    status: roles[0]?.meta?.status || 'Active',
    permissions: userPermissions.permissions || {},
    dashboardVisibility: userPermissions.dashboardVisibility || {},
    flowFeatures: userPermissions.flowFeatures || {},
    dataAccess: userPermissions.dataAccess || {},
    sessionId: decoded.id,
    expiresAt: new Date(decoded.exp * 1000) // Convert JWT exp to Date
  };
}

async function getUserFromCacheOrDB(userId, tenantId) {
  const redisClient = await getRedisClient();
  const cacheKey = `user:${tenantId}:${userId}`;
  
  // Try Redis first
  if (redisClient && redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      // Redis error, fall through to DB
      console.warn('Redis get error, falling back to DB:', error.message);
    }
  }
  
  // Fallback to DB (tenant is determined by database, so no tenantId in query)
  const usersCollection = await getUsersCollection(tenantId);
  const user = await findOne(usersCollection, {
    id: userId
  });
  
  // Store in Redis if available (no TTL - persists until logout)
  if (user && redisClient && redisClient.isOpen) {
    try {
      await redisClient.set(cacheKey, JSON.stringify(user));
    } catch (error) {
      // Ignore Redis set errors
    }
  }
  
  return user;
}

/**
 * Invalidate user cache in Redis (when user data changes)
 */
async function invalidateUserCache(userId, tenantId) {
  const redisClient = await getRedisClient();
  if (redisClient && redisClient.isOpen) {
    try {
      // Delete user and roles cache
      await redisClient.del(`user:${tenantId}:${userId}`);
      await redisClient.del(`roles:${tenantId}:${userId}`);
      
      // Delete permission caches - we'll delete a range of common token versions
      // Since tokenVersion increments on logout, we delete versions 1-10 to cover most cases
      const keysToDelete = [];
      for (let ver = 1; ver <= 10; ver++) {
        keysToDelete.push(`perm:${tenantId}:${userId}:${ver}`);
      }
      
      if (keysToDelete.length > 0) {
        await redisClient.del(keysToDelete);
      }
    } catch (error) {
      // Ignore Redis errors
    }
  }
}


export async function refreshAccessToken(refreshToken, deviceInfo) {
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, config.jwt.secret, {
      algorithms: ['HS256']
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Refresh token expired');
    }
    throw new Error('Invalid refresh token');
  }
  
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid token type');
  }
  
  const tenantId = decoded.tenantId;
  if (!tenantId) {
    throw new Error('Tenant ID not found in token');
  }
  
  const sessionId = decoded.id;
  
  // Get session with user data, roles, and permissions (no Redis/DB fallback)
  const session = await getSessionBySessionId(sessionId, tenantId);
  
  if (!session) {
    throw new Error('Session not found or expired');
  }
  
  // Extract user data, roles, and permissions from session
  const user = session.userData;
  if (!user) {
    throw new Error('User data not found in session');
  }
  
  // Check token version (for logout/invalidation) - MySQL returns snake_case column names
  if (user.token_version && decoded.ver && user.token_version !== decoded.ver) {
    throw new Error('Token invalidated');
  }
  
  const roles = session.roles || [];
  const userPermissions = session.permissions || {
    permissions: {},
    dashboardVisibility: {},
    flowFeatures: {},
    dataAccess: {}
  };
  
  // Generate new access token from session data (no Redis/DB queries)
  const accessToken = generateAccessToken(user, sessionId, roles, userPermissions, tenantId);
  
  // Update session with new access token (refresh token and XSRF token remain the same)
  session.accessToken = accessToken;
  sessionStore.set(sessionId, session);
  
  return {
    accessToken,
    refreshToken: refreshToken, // Return the same refresh token (not regenerated)
    xsrfToken: session.xsrfToken, // Return the same XSRF token (not regenerated)
    expiresAt: new Date(decoded.exp * 1000) // Convert JWT exp to Date
  };
}


export async function logout(refreshToken) {
  // Verify refresh token to get user ID
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, config.jwt.secret, {
      algorithms: ['HS256']
    });
  } catch (error) {
    // If token is invalid/expired, logout is already effective
    return;
  }
  
  // Validate token type
  if (decoded.type !== 'refresh') {
    return;
  }
  
  // Get tenantId from token
  const tenantId = decoded.tenantId;
  if (!tenantId) {
    return;
  }
  
  // Invalidate all tokens by incrementing tokenVersion
  const usersCollection = await getUsersCollection(tenantId);
  const { pool, table } = usersCollection;
  const connection = await pool.getConnection();
  
  try {
      await connection.execute(
        `UPDATE \`${table}\` SET token_version = token_version + 1, updated_at = ? WHERE id = ?`,
        [new Date(), decoded.sub] // UUID string (tenant is determined by database)
      );
  } finally {
    connection.release();
  }
  
  // Invalidate Redis cache for this user
  await invalidateUserCache(decoded.sub, tenantId);
  
  // Optionally delete session for tracking purposes
  if (decoded.id) {
    await revokeSessionBySessionId(decoded.id, tenantId);
  }
}

