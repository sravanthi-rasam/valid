import rateLimit from 'express-rate-limit';
import { config } from '../config/index.js';

/**
 * General rate limiter
 */
export const generalRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Login rate limiter (stricter)
 */
export const loginRateLimiter = rateLimit({
  windowMs: config.rateLimit.window * 1000,
  max: config.rateLimit.login,
  message: 'Too many login attempts, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // Don't count successful logins
});


