import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env file from the Backend-Superadmin root directory (two levels up from src/config)
dotenv.config({ path: path.join(__dirname, '../../.env') });

// Validate required environment variables
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is required in .env file');
}

export const config = {
  // Server
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // Database (MySQL)
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'AuthDb',
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10),
  },
  
  // MongoDB
  mongodb: {
    uri: process.env.MONGODB_URI || process.env.MONGODB_URL || 'mongodb://localhost:27017',
    dbName: process.env.MONGODB_DB_NAME || 'talentgrid',
  },
  
  // Redis
  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379/1',
  },
  
  // JWT
  jwt: {
    secret: process.env.JWT_SECRET,
    accessTokenExpires: parseInt(process.env.ACCESS_TOKEN_EXPIRES || '3600', 10), // Default: 1 hour (configurable via ACCESS_TOKEN_EXPIRES env var)
    refreshTokenExpires: parseInt(process.env.REFRESH_TOKEN_EXPIRES || '604800', 10), // 7 days
  },
  
  // Debug: Log JWT config on startup
  _debug: (() => {
    const expiresIn = parseInt(process.env.ACCESS_TOKEN_EXPIRES || '3600', 10);
    console.log(`[Config] Access token expiration: ${expiresIn} seconds (${expiresIn / 60} minutes)`);
    return true;
  })(),
  
  // Cookies
  cookie: {
    domain: process.env.COOKIE_DOMAIN || undefined,
    sameSite: process.env.COOKIE_SAMESITE || 'Strict',
    secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  },
  
  // CORS
  cors: {
    frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(','),
  },
  
  // Subdomain Configuration
  subdomain: {
    domain: process.env.DOMAIN || 'localhost',
    defaultTenant: process.env.DEFAULT_TENANT || 'default',
  },
  
  // Rate Limiting
  rateLimit: {
    login: parseInt(process.env.RATE_LIMIT_LOGIN || '5', 10),
    window: parseInt(process.env.RATE_LIMIT_WINDOW || '60', 10),
  },
  
  // Security
  security: {
    maxLoginAttempts: parseInt(process.env.MAX_LOGIN_ATTEMPTS || '5', 10),
    lockoutDuration: parseInt(process.env.LOCKOUT_DURATION || '900', 10), // 15 minutes
  },
};

