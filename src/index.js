import express from 'express';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config/index.js';
import { swaggerSpec } from './config/swagger.js';
import { corsMiddleware } from './middleware/cors.js';
import { generalRateLimiter, loginRateLimiter } from './middleware/rateLimiter.js';
import authRoutes from './routes/authRoutes.js';
import organizationRoutes from './routes/organizationRoutes.js';
import userRoutes from './routes/userRoutes.js';
import roleRoutes from './routes/roleRoutes.js';
import jobRoutes from './routes/jobRoutes.js';
import verificationRoutes from './routes/verificationRoutes.js';
import { connectDB, closeDB } from './db/index.js';
import { connectMongoDB, closeMongoDB, getMongoClient } from './db/mongodb.js';
import { initializeDatabase } from './db/init.js';
import { autoInitializeDatabases } from './db/autoInit.js';
import { closeRedis, checkRedisStatus } from './redis/index.js';
import { tenantExtractorMiddleware } from './middleware/tenantExtractor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(corsMiddleware);
app.use(tenantExtractorMiddleware);
app.use(generalRateLimiter);

// Request logging middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  
  const originalEnd = res.end;
  res.end = function(chunk, encoding) {
    const duration = Date.now() - startTime;
    const statusCode = res.statusCode;
    const method = req.method;
    const path = req.originalUrl || req.url;
    
    console.log(`${method} ${path} ${statusCode} (${duration}ms)`);
    
    originalEnd.call(this, chunk, encoding);
  };
  
  next();
});

// Static file serving for uploads
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Static file serving for Swagger custom scripts
app.use('/swagger-assets', express.static(path.join(__dirname, 'public')));

// Swagger Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'Superadmin API Documentation',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: false,
    filter: true,
    tryItOutEnabled: true,
  }
}));

app.get('/api-docs.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});

// Health check endpoints
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'superadmin-service',
    timestamp: new Date().toISOString()
  });
});

app.get('/ready', async (req, res) => {
  try {
    const db = await connectDB();
    await db.admin().ping();
    const dbStatus = 'connected';
    
    res.json({
      status: 'ready',
      service: 'superadmin-service',
      database: dbStatus,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'superadmin-service',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Routes - Superadmin-specific routes only
app.use('/auth', loginRateLimiter, authRoutes);
app.use('/organizations', organizationRoutes);
app.use('/users', userRoutes);
app.use('/roles', roleRoutes);
app.use('/jobs', jobRoutes);
app.use('/verifications', verificationRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error'
  });
});

// Start server
const PORT = config.port || 5000; // Port 5000 for superadmin backend

async function startServer() {
  try {
    await connectDB();
    
    const mongoConnectionPromise = connectMongoDB().catch(() => {
      // Connection failed silently, server continues
    });
    
    await autoInitializeDatabases();
    await initializeDatabase();
    
    const redisStatus = await checkRedisStatus();
    
    app.listen(PORT, () => {
      console.log(`🚀 Superadmin Service running on port ${PORT}`);
      console.log(`📊 Redis: ${redisStatus ? '✅ Running' : '❌ Not running'}`);
      Promise.race([
        mongoConnectionPromise,
        new Promise(resolve => setTimeout(resolve, 4000))
      ]).then(() => {
        const mongoClient = getMongoClient();
        if (mongoClient) {
          console.log(`🍃 MongoDB: ✅ Connected`);
        }
      });
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully...');
  await closeDB();
  await closeMongoDB();
  await closeRedis();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully...');
  await closeDB();
  await closeRedis();
  process.exit(0);
});

export default app;
