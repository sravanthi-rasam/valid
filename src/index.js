import express from 'express';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import path from 'path';
import fs from 'fs';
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
import candidateRoutes from './routes/candidateRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import razorpayRoutes from './routes/razorpayRoutes.js';
import courseRoutes from './routes/courseRoutes.js';
import { connectDB, closeDB } from './db/index.js';
import { connectMongoDB, closeMongoDB } from './db/mongodb.js';
import { initializeDatabase } from './db/init.js';
import { autoInitializeDatabases } from './db/autoInit.js';
import { closeRedis } from './redis/index.js';
import { tenantExtractorMiddleware } from './middleware/tenantExtractor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Print project file/folder structure to console */
function printProjectStructure(dir, prefix = '') {
  const skip = ['node_modules', '.git', 'package-lock.json'];
  let items = [];
  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  items = items.filter((i) => !skip.includes(i.name));
  items.sort((a, b) => (a.isDirectory() === b.isDirectory() ? 0 : a.isDirectory() ? -1 : 1));
  items.forEach((item, i) => {
    const isLast = i === items.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    const name = item.isDirectory() ? item.name + '/' : item.name;
    console.log(prefix + connector + name);
    if (item.isDirectory()) {
      const subPrefix = prefix + (isLast ? '    ' : '│   ');
      printProjectStructure(path.join(dir, item.name), subPrefix);
    }
  });
}

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(corsMiddleware);
app.use(tenantExtractorMiddleware);
app.use(generalRateLimiter);

// Static file serving for uploads
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Static file serving for Swagger custom scripts
app.use('/swagger-assets', express.static(path.join(__dirname, 'public')));

// Swagger Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'Superadmin + Candidate API Documentation',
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
    service: 'superadmin-candidate-service',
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
      service: 'superadmin-candidate-service',
      database: dbStatus,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'superadmin-candidate-service',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Routes - Superadmin + Candidate (no admin APIs)
app.use('/auth', loginRateLimiter, authRoutes);
app.use('/organizations', organizationRoutes);
app.use('/users', userRoutes);
app.use('/roles', roleRoutes);
app.use('/jobs', jobRoutes);
app.use('/verifications', verificationRoutes);
app.use('/candidates', candidateRoutes);
app.use('/payments', paymentRoutes);
app.use('/razorpay', razorpayRoutes);
app.use('/verification', verificationRoutes); // Alias for candidate compatibility
app.use('/api', courseRoutes);

// Auth Aliases for /api prefix
app.post('/api/login', loginRateLimiter, authRoutes);
app.post('/api/signup', loginRateLimiter, authRoutes);
app.post('/api/candidate/login', loginRateLimiter, authRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err, req, res, next) => {
  if (err.status !== 404) {
    console.error(err.message);
  }
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error'
  });
});

// Start server
const PORT = config.port || 5000;

async function startServer() {
  try {
    await connectDB();
    connectMongoDB().catch(() => { });
    await autoInitializeDatabases();
    await initializeDatabase();

    app.listen(PORT, () => {
      const tokenExpiry = config.jwt?.accessTokenExpires;
      const tokenMinutes = tokenExpiry ? Math.floor(tokenExpiry / 60) : 0;
      const rootDir = path.join(__dirname, '..');
      console.log(`Superadmin + Candidate Service running on port ${PORT}`);
      console.log(`Token expiry: ${tokenExpiry}s (${tokenMinutes} min)`);
      console.log('\nProject structure:');
      console.log(path.basename(rootDir) + '/');
      printProjectStructure(rootDir, '');
      console.log('');
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();

// Graceful shutdown
process.on('SIGTERM', async () => {
  await closeDB();
  await closeMongoDB();
  await closeRedis();
  process.exit(0);
});

process.on('SIGINT', async () => {
  await closeDB();
  await closeMongoDB();
  await closeRedis();
  process.exit(0);
});

export default app;
