import { createClient } from 'redis';
import { config } from '../config/index.js';

let redisClient = null;
let connectionAttempted = false;
let connectionFailed = false;

/**
 * Get or create Redis client
 */
export async function getRedisClient() {
  // If already connected, return client
  if (redisClient && redisClient.isOpen) {
    return redisClient;
  }

  // If connection already failed, don't retry
  if (connectionFailed) {
    return null;
  }

  // Prevent multiple connection attempts
  if (connectionAttempted) {
    return null;
  }

  connectionAttempted = true;
  let errorLogged = false;

  try {
    redisClient = createClient({
      url: config.redis.url,
      socket: {
        reconnectStrategy: false // Don't auto-reconnect
      }
    });

    // Error handler for connection issues (suppress duplicate logs)
    redisClient.on('error', (err) => {
      // Only log once, regardless of whether error event or catch block fires first
      if (!errorLogged) {
        errorLogged = true;
        connectionFailed = true;
        console.warn('⚠️  Redis not available, continuing without Redis cache');
      }
    });

    redisClient.on('connect', () => {
      console.log('✅ Redis connected');
      connectionFailed = false;
      errorLogged = false;
    });

    await redisClient.connect();
    connectionFailed = false;
    errorLogged = false;
    return redisClient;
  } catch (error) {
    // Only log once, regardless of whether error event or catch block fires first
    if (!errorLogged) {
      errorLogged = true;
      connectionFailed = true;
      console.warn('⚠️  Redis connection failed, continuing without Redis cache');
    }
    redisClient = null;
    return null;
  }
}

/**
 * Check if Redis is running (without connecting)
 */
export async function checkRedisStatus() {
  try {
    const testClient = createClient({
      url: config.redis.url,
      socket: {
        connectTimeout: 1000, // 1 second timeout
        reconnectStrategy: false
      }
    });
    
    // Add timeout wrapper to prevent hanging
    const connectPromise = testClient.connect();
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Timeout')), 1500)
    );
    
    await Promise.race([connectPromise, timeoutPromise]);
    await testClient.quit();
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Close Redis connection
 */
export async function closeRedis() {
  if (redisClient && redisClient.isOpen) {
    await redisClient.quit();
    redisClient = null;
  }
}

