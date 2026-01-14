import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { getUsersCollection, getUserRolesCollection, getRolesCollection } from '../db/index.js';
import { findOne } from '../db/mysql.js';
import { refreshAccessToken } from '../services/authService.js';

/**
 * JWT Authentication Middleware
 * Validates JWT access token from Authorization header or access_token cookie
 */
export async function authenticateJWT(req, res, next) {
  try {
    // Get token from Authorization header or cookie
    let token = null;
    
    // Check Authorization header
    const authHeader = req.headers.authorization;
    if (authHeader) {
      // Handle both "Bearer <token>" and just the token
      if (authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      } else if (authHeader.startsWith('bearer ')) {
        token = authHeader.substring(7).trim();
      } else {
        // Sometimes Swagger might send token without "Bearer " prefix
        token = authHeader.trim();
      }
    }
    
    // Access token should ONLY come from Authorization header (not from cookies)
    // Cookies are not used for access tokens - only refresh_token and XSRF-TOKEN
    
    if (!token) {
      return res.status(401).json({ error: 'Access token required' });
    }
    
    // Remove any quotes or extra whitespace that might have been added
    token = token.replace(/^["']|["']$/g, '').trim();
    
      // Verify JWT token
      try {
        // Check if token looks valid (has 3 parts separated by dots)
        const tokenParts = token.split('.');
        if (tokenParts.length !== 3) {
          console.error('Invalid token format - expected 3 parts, got:', tokenParts.length);
          return res.status(401).json({ 
            error: 'Invalid token format',
            details: 'Token must have 3 parts separated by dots'
          });
        }
        
        // Decode without verification first to check expiration
        let decodedWithoutVerify;
        try {
          decodedWithoutVerify = jwt.decode(token, { complete: true });
        } catch (decodeError) {
          console.error('[Token Check] Failed to decode token:', decodeError.message);
        }
        
        if (decodedWithoutVerify && decodedWithoutVerify.payload) {
          const now = Math.floor(Date.now() / 1000);
          const exp = decodedWithoutVerify.payload.exp;
          const iat = decodedWithoutVerify.payload.iat;
          if (exp) {
            const expiresIn = exp - now;
            const tokenLifetime = exp - (iat || exp);
            console.log(`[Token Check] Token details:`, {
              issuedAt: iat ? new Date(iat * 1000).toISOString() : 'N/A',
              expiresAt: new Date(exp * 1000).toISOString(),
              currentTime: new Date().toISOString(),
              tokenLifetimeSeconds: tokenLifetime,
              expiresInSeconds: expiresIn,
              isExpired: expiresIn <= 0
            });
            if (expiresIn <= 0) {
              console.log(`[Token Check] ⚠️ Token expired ${Math.abs(expiresIn)} seconds ago`);
            } else {
              console.log(`[Token Check] ✅ Token expires in ${expiresIn} seconds (${Math.floor(expiresIn / 60)} min ${expiresIn % 60} sec)`);
            }
          }
        }
        
        const decoded = jwt.verify(token, config.jwt.secret, {
          algorithms: ['HS256']
        });
        
        // Get tenant and organization from token
        const tenantId = decoded.tenantId;
        const organizationId = decoded.organizationId || tenantId; // Fallback to tenantId for backward compatibility
        
        if (!tenantId) {
          return res.status(401).json({ error: 'Invalid token: tenant ID missing' });
        }
        
        // Verify user exists and token version matches
        // Use organizationId (UUID) for database operations, not tenantId
        // Special case: if organizationId is "superadmin", use it directly
        const dbIdentifier = (organizationId === 'superadmin' || organizationId === tenantId) && tenantId === 'superadmin' 
          ? 'superadmin' 
          : organizationId;
        
        // For candidates, check candidates table; for other users, check users table
        const userType = decoded.userType;
        let user = null;
        
        if (userType === 'CANDIDATE') {
          // Candidates are stored in candidates table
          const { getCandidatesCollection } = await import('../db/index.js');
          const candidatesCollection = await getCandidatesCollection(dbIdentifier);
          user = await findOne(candidatesCollection, {
            id: decoded.sub // UUID string
          });
        } else {
          // Regular users (superadmin, admin, etc.) are in users table
          const usersCollection = await getUsersCollection(dbIdentifier);
          user = await findOne(usersCollection, {
            id: decoded.sub // UUID string
          });
        }
      
      if (!user) {
        console.error(`[Auth Middleware] User not found:`, {
          id: decoded.sub,
          userType: decoded.userType,
          email: decoded.email,
          dbIdentifier: dbIdentifier,
          table: userType === 'CANDIDATE' ? 'candidates' : 'users'
        });
        return res.status(401).json({ error: 'User not found' });
      }
      
      // Check token version (for logout/invalidation) - MySQL returns snake_case column names
      // Candidates might not have token_version field, so check if it exists
      const tokenVersion = user.token_version || user.tokenVersion;
      if (tokenVersion && decoded.ver && tokenVersion !== decoded.ver) {
        return res.status(401).json({ error: 'Token invalidated' });
      }
      
      // Log successful authentication for debugging
      console.log(`[Auth Middleware] ✅ User authenticated:`, {
        id: decoded.sub,
        userType: decoded.userType,
        email: decoded.email,
        role: decoded.role,
        tenantId: decoded.tenantId
      });
      
      // Attach user info to request (including roles and permissions from token)
      req.user = {
        id: decoded.sub,
        tenantId: decoded.tenantId,
        organizationId: organizationId, // Include organizationId for database operations
        sessionId: decoded.id,
        email: decoded.email,
        role: decoded.role,
        roles: decoded.roles || [],
        userType: decoded.userType || null,
        vendorId: decoded.vendorId || null,
        clientId: decoded.clientId || null,
        permissions: decoded.permissions || {},
        dashboardVisibility: decoded.dashboardVisibility || {},
        flowFeatures: decoded.flowFeatures || {},
        dataAccess: decoded.dataAccess || {}
      };
      
      next();
    } catch (jwtError) {
      if (jwtError.name === 'TokenExpiredError') {
        // Token expired - return error without removing cookies
        // Cookies remain in browser, frontend should handle refresh
        return res.status(401).json({ 
          error: 'Token expired'
        });
      } else if (jwtError.name === 'JsonWebTokenError') {
        console.error('JWT verification error:', {
          name: jwtError.name,
          message: jwtError.message,
          tokenLength: token?.length,
          tokenStart: token?.substring(0, 50)
        });
        return res.status(401).json({ 
          error: 'Invalid token',
          details: jwtError.message 
        });
      } else {
        console.error('Token verification error:', {
          name: jwtError.name,
          message: jwtError.message,
          stack: jwtError.stack
        });
        return res.status(401).json({ 
          error: 'Token verification failed',
          details: jwtError.message 
        });
      }
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({ error: 'Authentication error' });
  }
}

/**
 * Optional JWT authentication - doesn't fail if no token
 */
export async function optionalAuth(req, res, next) {
  try {
    let token = null;
    
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }
    
    // Access token should ONLY come from Authorization header (not from cookies)
    
    if (token) {
      try {
        const decoded = jwt.verify(token, config.jwt.secret, {
          algorithms: ['HS256']
        });
        
        // Get tenant and organization from token
        const tenantId = decoded.tenantId;
        const organizationId = decoded.organizationId || tenantId; // Fallback to tenantId for backward compatibility
        
        if (tenantId) {
          // Use organizationId (UUID) for database operations, not tenantId
          const dbIdentifier = (organizationId === 'superadmin' || organizationId === tenantId) && tenantId === 'superadmin' 
            ? 'superadmin' 
            : organizationId;
          
          const usersCollection = await getUsersCollection(dbIdentifier);
          // Tenant is determined by database connection, not a column
          const user = await findOne(usersCollection, {
            id: decoded.sub // UUID string
          });
          
          // MySQL returns snake_case column names
          const tokenVersion = user.token_version || user.tokenVersion;
          if (user && (!tokenVersion || !decoded.ver || tokenVersion === decoded.ver)) {
            req.user = {
              id: decoded.sub,
              tenantId: decoded.tenantId,
              organizationId: organizationId, // Include organizationId for database operations
              sessionId: decoded.id,
              email: decoded.email,
              role: decoded.role,
              roles: decoded.roles || [],
              userType: decoded.userType || null,
              vendorId: decoded.vendorId || null,
              clientId: decoded.clientId || null,
              permissions: decoded.permissions || {},
              dashboardVisibility: decoded.dashboardVisibility || {},
              flowFeatures: decoded.flowFeatures || {},
              dataAccess: decoded.dataAccess || {}
            };
          }
        }
      } catch (error) {
        // Ignore token errors for optional auth
      }
    }
    
    next();
  } catch (error) {
    next();
  }
}

/**
 * Middleware to verify user is superadmin
 * Must be used after authenticateJWT middleware
 */
export async function requireSuperAdmin(req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    
    const tenantId = req.user.tenantId;
    const organizationId = req.user.organizationId || tenantId;
    
    // Check if user is in superadmin tenant
    if (tenantId !== 'superadmin') {
      return res.status(403).json({ error: 'Superadmin access required' });
    }
    
    // Verify user has SUPER_ADMIN role
    // Use organizationId for database operations (for superadmin, it's "superadmin")
    const dbIdentifier = organizationId === 'superadmin' ? 'superadmin' : organizationId;
    const userRolesCollection = await getUserRolesCollection(dbIdentifier);
    const rolesCollection = await getRolesCollection(dbIdentifier);
    
    // Find SUPER_ADMIN role (tenant is determined by database connection, not a column)
    const superAdminRole = await findOne(rolesCollection, {
      name: 'SUPER_ADMIN'
    });
    
    if (!superAdminRole) {
      return res.status(403).json({ error: 'Superadmin role not found' });
    }
    
    // Check if user has SUPER_ADMIN role (tenant is determined by database connection, not a column)
    const userRole = await findOne(userRolesCollection, {
      user_id: req.user.id, // UUID string - MySQL uses snake_case column names
      role_id: superAdminRole.id // UUID string - MySQL uses snake_case column names
    });
    
    if (!userRole) {
      return res.status(403).json({ error: 'Superadmin access required' });
    }
    
    next();
  } catch (error) {
    console.error('Superadmin middleware error:', error);
    return res.status(500).json({ error: 'Authorization error' });
  }
}