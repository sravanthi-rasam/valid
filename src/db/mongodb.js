import { MongoClient } from 'mongodb';
import { config } from '../config/index.js';

let client = null;
const dbCache = new Map(); // Cache for different organization database connections

/**
 * Connect to MongoDB
 */
export async function connectMongoDB() {
  // If client exists, just return it (don't verify every time - too slow)
  if (client) {
    return client;
  }

  // Read from environment variable first, then config
  // Support both MONGODB_URI and MONGODB_URL (common variations)
  const mongoUrl = process.env.MONGODB_URI || process.env.MONGODB_URL || config.mongodb.uri;
  const dbName = process.env.MONGODB_DB_NAME || config.mongodb.dbName;

  // Debug: Log what we're trying to connect to
  console.log('[MongoDB] Attempting connection...');
  console.log('[MongoDB] MONGODB_URI from env:', process.env.MONGODB_URI ? 'SET' : 'NOT SET');
  console.log('[MongoDB] MONGODB_URL from env:', process.env.MONGODB_URL ? 'SET' : 'NOT SET');
  console.log('[MongoDB] Using URI:', mongoUrl ? (mongoUrl.length > 30 ? mongoUrl.substring(0, 30) + '...' : mongoUrl) : 'NONE');
  console.log('[MongoDB] Database name:', dbName);

  if (!mongoUrl) {
    console.error('❌ MONGODB_URI not set in .env file or config');
    return null;
  }

  try {
    const newClient = new MongoClient(mongoUrl, {
      serverSelectionTimeoutMS: 5000, // Timeout after 5 seconds
      connectTimeoutMS: 5000, // Connection timeout 5 seconds
      socketTimeoutMS: 45000,
      retryWrites: true,
      retryReads: true,
    });

    console.log('[MongoDB] Connecting...');
    // Connect with timeout
    await Promise.race([
      newClient.connect(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Connection timeout after 5 seconds')), 5000)
      )
    ]);
    
    console.log('[MongoDB] Connection opened, verifying with ping...');
    // Verify connection actually works by pinging
    await Promise.race([
      newClient.db('admin').admin().ping(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Ping timeout after 2 seconds')), 2000)
      )
    ]);
    
    // Only set client after successful connection and ping
    client = newClient;
    console.log(`✅ Connected to MongoDB: ${dbName}`);
    return client;
  } catch (error) {
    // Log the actual error for debugging
    console.error('❌ MongoDB connection error:', error.message);
    console.error('❌ Error details:', {
      name: error.name,
      code: error.code,
      message: error.message
    });
    client = null;
    return null;
  }
}

/**
 * Get MongoDB database for an organization
 * @param {string} organizationId - Organization ID
 * @returns {Promise<import('mongodb').Db>} MongoDB database instance
 */
export async function getMongoDB(organizationId = null) {
  // Check if client exists and is connected
  if (!client) {
    await connectMongoDB();
  }

  // Check if client is still null (connection failed)
  if (!client) {
    throw new Error('MongoDB client not connected. Please check your MONGODB_URI in .env file and ensure MongoDB is running.');
  }

  // Check if topology is closed and reconnect if needed (with quick timeout)
  try {
    await Promise.race([
      client.db('admin').admin().ping(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Ping timeout')), 1000)
      )
    ]);
  } catch (error) {
    // Topology is closed or connection lost, try to reconnect
    console.warn('⚠️  MongoDB connection lost, attempting to reconnect...');
    client = null; // Reset client
    await connectMongoDB();
    
    if (!client) {
      throw new Error('MongoDB client not connected. Please check your MONGODB_URI in .env file and ensure MongoDB is running.');
    }
  }

  // Use organization-specific database or default
  const dbName = organizationId === 'superadmin' || !organizationId 
    ? (process.env.MONGODB_DB_NAME || config.mongodb.dbName)
    : `${process.env.MONGODB_DB_NAME || config.mongodb.dbName}_${organizationId}`;

  // Check cache first
  if (dbCache.has(dbName)) {
    return dbCache.get(dbName);
  }

  const db = client.db(dbName);
  dbCache.set(dbName, db);
  return db;
}

/**
 * Get verification documents collection for an organization (MongoDB)
 * @param {string} organizationId - Organization ID
 * @returns {Promise<import('mongodb').Collection>} MongoDB collection
 */
export async function getVerificationDocumentsCollectionMongo(organizationId) {
  const db = await getMongoDB(organizationId);
  return db.collection('verification_documents');
}

/**
 * Get verification identification details collection for an organization (MongoDB)
 * @param {string} organizationId - Organization ID
 * @returns {Promise<import('mongodb').Collection>} MongoDB collection
 */
export async function getVerificationIdentificationDetailsCollectionMongo(organizationId) {
  const db = await getMongoDB(organizationId);
  return db.collection('verification_identification_details');
}

/**
 * Close MongoDB connection
 */
export async function closeMongoDB() {
  if (client) {
    await client.close();
    client = null;
    dbCache.clear();
    console.log('MongoDB connection closed');
  }
}

/**
 * Get MongoDB client (for checking connection status)
 */
export function getMongoClient() {
  return client;
}

export default {
  connectMongoDB,
  getMongoDB,
  getVerificationDocumentsCollectionMongo,
  closeMongoDB,
  getMongoClient
};

