import { v4 as uuidv4 } from 'uuid';
import { config } from '../config/index.js';

/**
 * In-memory session store
 * Key: sessionId
 * Value: { userId, tenantId, accessToken, refreshToken, xsrfToken, userData, roles, permissions, deviceInfo, issuedAt, expiresAt }
 * Sessions persist until explicit logout - no automatic cleanup
 */
export const sessionStore = new Map();

export async function createSession(userId, tenantId, deviceInfo = {}, userData = null, roles = [], permissions = {}, accessToken, refreshToken, xsrfToken, sessionId = null) {
  // Use provided sessionId or generate a new one
  const finalSessionId = sessionId || uuidv4();
  
  const expiresAt = new Date();
  expiresAt.setSeconds(expiresAt.getSeconds() + config.jwt.refreshTokenExpires);
  
  // Store session in memory with all tokens
  const session = {
    sessionId: finalSessionId,
    userId,
    tenantId,
    accessToken,
    refreshToken,
    xsrfToken,
    userData,
    roles,
    permissions,
    deviceInfo: {
      ip: deviceInfo.ip || 'unknown',
      userAgent: deviceInfo.userAgent || 'unknown',
    },
    issuedAt: new Date(),
    expiresAt
  };
  
  sessionStore.set(finalSessionId, session);
  
  return {
    sessionId: finalSessionId,
    expiresAt
  };
}

/**
 * Get session by sessionId from in-memory store
 * Sessions persist until logout - no expiration check
 * @param {string} sessionId - Session ID
 * @param {string} tenantId - Tenant ID
 * @returns {object|null} Session object or null if not found
 */
export async function getSessionBySessionId(sessionId, tenantId) {
  if (!sessionId || !tenantId) {
    return null;
  }
  
  const session = sessionStore.get(sessionId);
  
  if (!session) {
    return null;
  }
  
  // Check if session belongs to the tenant
  if (session.tenantId !== tenantId) {
    return null;
  }
  
  // Sessions persist until logout - no expiration check
  return session;
}

/**
 * Get all sessions for a user from in-memory store
 * @param {string} userId - User ID
 * @param {string} tenantId - Tenant ID
 * @returns {array} Array of session objects
 */
export async function getUserSessions(userId, tenantId) {
  const now = new Date();
  const userSessions = [];
  
  for (const [sessionId, session] of sessionStore.entries()) {
    if (session.userId === userId && session.tenantId === tenantId && session.expiresAt > now) {
      userSessions.push({
        sessionId: session.sessionId,
        issuedAt: session.issuedAt,
        expiresAt: session.expiresAt,
        deviceInfo: session.deviceInfo
      });
    }
  }
  
  return userSessions;
}

/**
 * Update XSRF token in session
 * @param {string} sessionId - Session ID
 * @param {string} xsrfToken - XSRF token
 * @returns {boolean} True if session was updated, false otherwise
 */
export async function updateSessionXSRFToken(sessionId, xsrfToken) {
  const session = sessionStore.get(sessionId);
  
  if (!session) {
    return false;
  }
  
  session.xsrfToken = xsrfToken;
  sessionStore.set(sessionId, session);
  return true;
}

/**
 * Revoke session by sessionId from in-memory store
 * @param {string} sessionId - Session ID
 * @param {string} tenantId - Tenant ID
 * @returns {boolean} True if session was deleted, false otherwise
 */
export async function revokeSessionBySessionId(sessionId, tenantId) {
  const session = sessionStore.get(sessionId);
  
  if (!session || session.tenantId !== tenantId) {
    return false;
  }
  
  sessionStore.delete(sessionId);
  return true;
}
