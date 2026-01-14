import cors from 'cors';
import { config } from '../config/index.js';

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, Postman, or Swagger UI)
    if (!origin) {
      return callback(null, true);
    }
    
    // Get the server URL for Swagger UI (same origin)
    const serverUrl = `http://localhost:${config.port}`;
    
    // Check if origin is Swagger UI (same server)
    if (origin.startsWith(serverUrl)) {
      return callback(null, true);
    }
    
    // Check if origin is in allowed list
    if (config.cors.allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      // In development, allow all origins for easier testing
      if (config.nodeEnv === 'development') {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-ID', 'X-Request-ID', 'x-tenant-id', 'x-refresh-token', 'X-Refresh-Token', 'X-CSRF-Token', 'x-csrf-token'],
  exposedHeaders: ['X-Request-ID'],
});


