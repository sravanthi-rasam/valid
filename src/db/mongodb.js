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

  const mongoUrl = process.env.MONGODB_URI || process.env.MONGODB_URL || config.mongodb.uri;
  if (!mongoUrl) {
    console.error('MongoDB: MONGODB_URI or MONGODB_URL required in .env');
    return null;
  }

  try {
    const newClient = new MongoClient(mongoUrl, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      retryWrites: true,
      retryReads: true,
    });

    await Promise.race([
      newClient.connect(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Connection timeout')), 5000)
      ),
    ]);

    await Promise.race([
      newClient.db('admin').admin().ping(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Ping timeout')), 2000)
      ),
    ]);

    client = newClient;
    console.log('MongoDB connected');
    return client;
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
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
    console.warn('MongoDB connection lost, reconnecting...');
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
 * Get courses collection (MongoDB)
 */
export async function getCoursesCollectionMongo(organizationId) {
  const db = await getMongoDB(organizationId);
  return db.collection('courses');
}

/**
 * Get enrollments collection (MongoDB)
 */
export async function getEnrollmentsCollectionMongo(organizationId) {
  const db = await getMongoDB(organizationId);
  return db.collection('enrollments');
}

/**
 * Close MongoDB connection
 */
export async function closeMongoDB() {
  if (client) {
    await client.close();
    client = null;
    dbCache.clear();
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
  getCoursesCollectionMongo,
  getEnrollmentsCollectionMongo,
  closeMongoDB,
  getMongoClient
};

