import crypto from 'crypto';

export function generateXSRFToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function validateXSRFToken(cookieToken, headerToken) {
  if (!cookieToken || !headerToken) {
    return false;
  }
  
  if (cookieToken.length !== headerToken.length) {
    return false;
  }
  
  try {
    return crypto.timingSafeEqual(
      Buffer.from(cookieToken),
      Buffer.from(headerToken)
    );
  } catch (error) {
    return false;
  }
}

