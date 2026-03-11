/**
 * MySQL Database Module
 * 
 * Production-ready MySQL database connection and operations module.
 * Handles connection pooling, table creation, and essential CRUD operations.
 * 
 * @module db/mysql
 */

import mysql from 'mysql2/promise';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config/index.js';

// ============================================================================
// CONNECTION MANAGEMENT
// ============================================================================

let pool = null;
const dbCache = new Map(); // Cache for different organization database connections

/**
 * Get database name for an organization
 * @param {string} organizationName - Organization name
 * @param {string} organizationId - Organization UUID
 * @returns {string} Database name
 */
export function getDatabaseName(organizationName, organizationId) {
  if (!organizationId || organizationId === 'default') {
    return 'superadmin';
  }

  if (organizationId === 'superadmin') {
    return 'superadmin';
  }

  const orgNamePrefix = organizationName.substring(0, 8).toLowerCase().replace(/\s+/g, '');
  const orgIdSuffix = organizationId.slice(-5);

  return `${orgNamePrefix}${orgIdSuffix}`;
}

/**
 * Get pool options with optional overrides
 */
function getPoolOptions(extra = {}) {
  const base = {
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    waitForConnections: true,
    connectionLimit: config.db.connectionLimit,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    ...extra,
  };
  if (config.db.ssl) {
    base.ssl = { rejectUnauthorized: false };
  }
  return base;
}

/**
 * Create MySQL connection pool
 * @returns {Promise<mysql.Pool>} Connection pool
 */
export async function connectDB() {
  if (!pool) {
    try {
      pool = mysql.createPool(getPoolOptions());

      const connection = await pool.getConnection();
      await connection.ping();
      connection.release();
      console.log('DB connected');
      return pool;
    } catch (error) {
      console.error('MySQL connection failed:', error.message);
      throw error;
    }
  }
  return pool;
}

/**
 * Get database connection for a specific organization
 * @param {string} organizationId - Organization UUID
 * @param {string} organizationName - Organization name (optional)
 * @returns {Promise<mysql.Pool>} MySQL connection pool
 */
export async function getDB(organizationId = null, organizationName = null) {
  if (!pool) {
    await connectDB();
  }

  const dbName = getDatabaseName(organizationName || '', organizationId);

  if (dbCache.has(dbName)) {
    return dbCache.get(dbName);
  }

  const tempPool = mysql.createPool(getPoolOptions({ connectionLimit: 1 }));

  const tempConnection = await tempPool.getConnection();
  try {
    const [databases] = await tempConnection.execute(
      `SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?`,
      [dbName]
    );

    if (databases.length === 0 && dbName) {
      if (organizationId === 'superadmin') {
        await tempConnection.execute(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
      } else {
        throw new Error(`Database ${dbName} does not exist. Please initialize the organization first.`);
      }
    }
  } finally {
    tempConnection.release();
    await tempPool.end();
  }

  const dbPool = mysql.createPool(getPoolOptions({ database: dbName }));

  dbCache.set(dbName, dbPool);
  return dbPool;
}

/**
 * Get database connection using tenantId directly as database name
 * @param {string} tenantId - Database name
 * @returns {Promise<mysql.Pool>} MySQL connection pool
 */
export async function getDBByTenantId(tenantId) {
  if (!pool) {
    await connectDB();
  }

  const dbName = tenantId === 'candidate' ? 'candidates' : tenantId;

  if (dbCache.has(dbName)) {
    return dbCache.get(dbName);
  }

  const tempPool = mysql.createPool(getPoolOptions({ connectionLimit: 1 }));

  const tempConnection = await tempPool.getConnection();
  try {
    const [databases] = await tempConnection.execute(
      `SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?`,
      [dbName]
    );

    if (databases.length === 0) {
      throw new Error(`Database "${dbName}" does not exist`);
    }
  } finally {
    tempConnection.release();
    await tempPool.end();
  }

  const dbPool = mysql.createPool(getPoolOptions({ database: dbName }));

  dbCache.set(dbName, dbPool);
  return dbPool;
}

/**
 * Close MySQL connection pool
 * @returns {Promise<void>}
 */
export async function closeDB() {
  if (pool) {
    await pool.end();
    pool = null;

    for (const [dbName, dbPool] of dbCache.entries()) {
      await dbPool.end();
    }
    dbCache.clear();

    console.log('✅ MySQL connection pools closed');
  }
}

/**
 * Create database for an organization
 * @param {string} organizationId - Organization UUID
 * @param {string} organizationName - Organization name
 * @returns {Promise<mysql.Pool>} Database pool
 */
export async function createOrganizationDatabase(organizationId, organizationName) {
  const dbName = getDatabaseName(organizationName || '', organizationId);

  if (!pool) {
    await connectDB();
  }

  await pool.execute(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
  console.log(`✅ Database created/verified: ${dbName}`);

  const dbPool = await getDB(organizationId, organizationName);
  await createTables(dbPool, organizationId);

  return dbPool;
}

// ============================================================================
// TABLE CREATION
// ============================================================================

/**
 * Create all tables for an organization database
 * Only includes tables required for the verification system
 * @param {mysql.Pool} dbPool - Database pool
 * @param {string} organizationId - Organization ID
 * @returns {Promise<void>}
 */
async function createTables(dbPool, organizationId) {
  const connection = await dbPool.getConnection();

  try {

    // 1. Users table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        username VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        name VARCHAR(255) NOT NULL,
        phone_number VARCHAR(50),
        company_name VARCHAR(255),
        user_type VARCHAR(50) NOT NULL,
        client_id VARCHAR(36),
        vendor_id VARCHAR(36),
        parent_user_id VARCHAR(36),
        status VARCHAR(50) DEFAULT 'active',
        token_version INT DEFAULT 1,
        failed_login_attempts INT DEFAULT 0,
        locked_until DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_email (email),
        INDEX idx_user_type (user_type),
        INDEX idx_status (status),
        INDEX idx_client_id (client_id),
        INDEX idx_vendor_id (vendor_id),
        INDEX idx_parent_user_id (parent_user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 1a. Organizations table (needed for autoInit)
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS organizations (
          id VARCHAR(36) PRIMARY KEY,
          organizationId VARCHAR(36) NOT NULL,
          tenantId VARCHAR(100) NOT NULL,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(255),
          phoneNumber VARCHAR(50),
          status VARCHAR(50) DEFAULT 'active',
          is_active BOOLEAN DEFAULT TRUE,
          is_subscribed BOOLEAN DEFAULT TRUE,
          createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
          updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_organization_uuid (organizationId),
          INDEX idx_tenantId (tenantId),
          INDEX idx_organizationId (organizationId),
          INDEX idx_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 1b. Permissions table (needed for all organizations - only created in superadmin for global catalog)
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS permissions (
          id VARCHAR(36) PRIMARY KEY,
          area VARCHAR(100) NOT NULL,
          action VARCHAR(50) NOT NULL,
          description TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY unique_area_action (area, action),
          INDEX idx_area (area),
          INDEX idx_action (action)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 1c. Roles table (needed for ALL organizations)
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS roles (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        scope_type VARCHAR(50),
        client_id VARCHAR(36),
        description TEXT,
        status VARCHAR(50) DEFAULT 'Active',
        meta TEXT,
        permissions JSON,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_name (name),
        INDEX idx_name (name),
        INDEX idx_scope_type (scope_type),
        INDEX idx_client_id (client_id),
        INDEX idx_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 1d. User Roles table (needed for ALL organizations)
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS user_roles (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        role_id VARCHAR(36) NOT NULL,
        client_id VARCHAR(36),
        vendor_id VARCHAR(36),
        assigned_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
        UNIQUE KEY unique_user_role (user_id, role_id),
        INDEX idx_user_id (user_id),
        INDEX idx_role_id (role_id),
        INDEX idx_client_id (client_id),
        INDEX idx_vendor_id (vendor_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 1e. Role Permissions table (needed for all organizations - only created in superadmin for global catalog)
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS role_permissions (
          id VARCHAR(36) PRIMARY KEY,
          role_id VARCHAR(36) NOT NULL,
          permission_id VARCHAR(36) NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
          FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
          UNIQUE KEY unique_role_permission (role_id, permission_id),
          INDEX idx_role_id (role_id),
          INDEX idx_permission_id (permission_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 2. Candidates table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS candidates (
          id VARCHAR(36) PRIMARY KEY,
          candidate_code VARCHAR(20) UNIQUE,
          name VARCHAR(255),
          email VARCHAR(255),
          phone_number VARCHAR(50),
          mobile VARCHAR(50),
          vendor_id VARCHAR(36),
          client_id VARCHAR(36),
          status VARCHAR(50) DEFAULT 'active',
          notes TEXT,
          is_registered BOOLEAN DEFAULT FALSE,
          otp VARCHAR(6),
          otp_expires_at DATETIME,
          college_name VARCHAR(255),
          education VARCHAR(255),
          address TEXT,
          digital_cv VARCHAR(255),
          verification_status VARCHAR(50) DEFAULT 'not_submitted',
          is_deleted BOOLEAN DEFAULT FALSE,
          deleted_at DATETIME NULL,
          last_login DATETIME NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY unique_email (email),
          INDEX idx_candidate_code (candidate_code),
          INDEX idx_is_registered (is_registered),
          INDEX idx_otp (otp),
          INDEX idx_verification_status (verification_status),
          INDEX idx_is_deleted (is_deleted),
          INDEX idx_vendor_id (vendor_id),
          INDEX idx_client_id (client_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // Add candidate_code column if it doesn't exist (for existing tables)
      try {
        await connection.execute(`
          ALTER TABLE candidates ADD COLUMN candidate_code VARCHAR(20) UNIQUE
        `);
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME' && error.code !== 'ER_DUP_KEYNAME') {
          console.warn('Could not add candidate_code column:', error.message);
        }
      }

      // Add last_login column if it doesn't exist (for existing tables)
      try {
        await connection.execute(`
          ALTER TABLE candidates ADD COLUMN last_login DATETIME NULL
        `);
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME') {
          console.warn('Could not add last_login column:', error.message);
        }
      }
    }

    // 3. Candidate Login table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS candidatelogin (
          id VARCHAR(36) PRIMARY KEY,
          candidate_id VARCHAR(36) NOT NULL,
          email VARCHAR(255) NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'active',
          token_version INT DEFAULT 1,
          failed_login_attempts INT DEFAULT 0,
          locked_until DATETIME NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          UNIQUE KEY unique_email (email),
          UNIQUE KEY unique_candidate_id (candidate_id),
          INDEX idx_email (email),
          INDEX idx_candidate_id (candidate_id),
          INDEX idx_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 4. Verifications table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verifications (
          id VARCHAR(36) PRIMARY KEY,
          verification_code VARCHAR(20) UNIQUE,
          candidate_id VARCHAR(36) NOT NULL,
          verification_status VARCHAR(50) DEFAULT 'not_submitted',
          assigned_to VARCHAR(36),
          assigned_at DATETIME,
          submitted_at DATETIME,
          verified_at DATETIME,
          verification_notes TEXT,
          is_reverification BOOLEAN DEFAULT FALSE,
          reverification_reason TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_candidate_id (candidate_id),
          INDEX idx_assigned_to (assigned_to),
          INDEX idx_verification_status (verification_status),
          INDEX idx_verification_code (verification_code)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 5. Verification Identification Details
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_identification_details (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          identification_type VARCHAR(50) NOT NULL,
          document_number VARCHAR(100),
          full_name VARCHAR(255),
          date_of_birth DATE,
          father_name VARCHAR(255),
          address TEXT,
          photo_url VARCHAR(500),
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id),
          INDEX idx_identification_type (identification_type)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 6. Verification Personal Details
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_personal_details (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          personal_details_json JSON,
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 7. Verification Education
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_education (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          education_type VARCHAR(100) NOT NULL,
          institution_name VARCHAR(255),
          course_name VARCHAR(255),
          year_of_passing INT,
          percentage_marks DECIMAL(5,2),
          document_url VARCHAR(500),
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 8. Verification Experience
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_experience (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          experience_type VARCHAR(100) NOT NULL,
          job_title VARCHAR(255),
          company_name VARCHAR(255),
          start_date DATE,
          end_date DATE,
          employment_type VARCHAR(100),
          document_url VARCHAR(500),
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 9. Verification Emergency Contacts
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_emergency_contacts (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          contact_name VARCHAR(255),
          relationship VARCHAR(100),
          phone_number VARCHAR(50),
          email VARCHAR(255),
          address TEXT,
          document_url VARCHAR(500),
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 10. Verification Criminal (PVC)
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS verification_criminal (
          id VARCHAR(36) PRIMARY KEY,
          verification_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          verification_type VARCHAR(100) NOT NULL,
          police_station VARCHAR(255),
          verification_number VARCHAR(100),
          verification_date DATE,
          status VARCHAR(50) DEFAULT 'pending',
          document_url VARCHAR(500),
          verification_text TEXT,
          verified_by VARCHAR(36),
          verified_at DATETIME,
          is_verified BOOLEAN DEFAULT FALSE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (verification_id) REFERENCES verifications(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
          INDEX idx_verification_id (verification_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 11. Candidate Payments
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS candidate_payments (
          id VARCHAR(36) PRIMARY KEY,
          payment_id VARCHAR(100) NOT NULL UNIQUE,
          order_id VARCHAR(100),
          total_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
          payment_status VARCHAR(50) DEFAULT 'pending',
          payment_method VARCHAR(50),
          transaction_id VARCHAR(100),
          payment_type VARCHAR(50),
          description TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_payment_id (payment_id),
          INDEX idx_order_id (order_id),
          INDEX idx_payment_status (payment_status),
          INDEX idx_created_at (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 12. Candidate Payment Mappings
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS candidate_payment_mappings (
          id VARCHAR(36) PRIMARY KEY,
          payment_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (payment_id) REFERENCES candidate_payments(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          UNIQUE KEY unique_payment_candidate (payment_id, candidate_id),
          INDEX idx_payment_id (payment_id),
          INDEX idx_candidate_id (candidate_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 13. Service Payments
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS service_payments (
          id VARCHAR(36) PRIMARY KEY,
          payment_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          services JSON NOT NULL,
          verifications JSON,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (payment_id) REFERENCES candidate_payments(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          INDEX idx_payment_id (payment_id),
          INDEX idx_candidate_id (candidate_id),
          INDEX idx_created_at (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 14. Candidate Verification Status
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS candidate_verification_status (
          id VARCHAR(36) PRIMARY KEY,
          userid VARCHAR(36) NOT NULL,
          reverification_status BOOLEAN DEFAULT 0,
          verification_status BOOLEAN DEFAULT 0,
          fullyverify_status BOOLEAN DEFAULT 0,
          education_verify BOOLEAN DEFAULT 0,
          experience_verify BOOLEAN DEFAULT 0,
          pvc_verify BOOLEAN DEFAULT 0,
          education BOOLEAN DEFAULT 0,
          experience BOOLEAN DEFAULT 0,
          pvc BOOLEAN DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (userid) REFERENCES candidates(id) ON DELETE CASCADE,
          UNIQUE KEY unique_userid (userid),
          INDEX idx_userid (userid),
          INDEX idx_verification_status (verification_status),
          INDEX idx_fullyverify_status (fullyverify_status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 15. Jobs table
    await connection.execute(`
        CREATE TABLE IF NOT EXISTS jobs (
          id VARCHAR(36) PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          category VARCHAR(255),
          experience_min INT,
          experience_max INT,
          openings INT,
          ctc_min DECIMAL(10,2),
          ctc_max DECIMAL(10,2),
          location VARCHAR(255),
          work_mode VARCHAR(50),
          job_type VARCHAR(50),
          application_deadline DATETIME,
          priority_level VARCHAR(50),
          company VARCHAR(255),
          description TEXT,
          skills TEXT,
          education TEXT,
          benefits TEXT,
          tags TEXT,
          apply_method VARCHAR(50) DEFAULT 'internal',
          application_link VARCHAR(500),
          job_status VARCHAR(50) DEFAULT 'Active',
          requirement_category VARCHAR(255),
          customer_reference_id VARCHAR(255),
          manager_name VARCHAR(255),
          spoc_email VARCHAR(255),
          spoc_phone VARCHAR(50),
          internal_remarks TEXT,
          work_shift VARCHAR(50),
          notice_period VARCHAR(50),
          publish_platforms TEXT,
          show_to_candidates BOOLEAN DEFAULT 1,
          created_by VARCHAR(36),
          views INT DEFAULT 0,
          applications INT DEFAULT 0,
          posted_at DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_created_by (created_by),
          INDEX idx_job_status (job_status),
          INDEX idx_posted_at (posted_at),
          INDEX idx_show_to_candidates (show_to_candidates)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

    // 16. Job Visibility Settings table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS job_visibility_settings (
          id VARCHAR(36) PRIMARY KEY,
          job_id VARCHAR(36) NOT NULL,
          visibility_type VARCHAR(50) NOT NULL,
          share_link VARCHAR(500),
          is_active BOOLEAN DEFAULT TRUE,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
          INDEX idx_job_id (job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 17. Admin Credits table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS admin_credits (
          id VARCHAR(36) PRIMARY KEY,
          admin_id VARCHAR(36) NOT NULL,
          organization_id VARCHAR(36) NOT NULL,
          company VARCHAR(255),
          screening_balance INT DEFAULT 0,
          screening_price DECIMAL(10, 2) DEFAULT 10.00,
          short_screen_balance INT DEFAULT 0,
          short_screen_price DECIMAL(10, 2) DEFAULT 5.00,
          ai_assess_balance INT DEFAULT 0,
          ai_assess_price DECIMAL(10, 2) DEFAULT 15.00,
          bg_verify_balance INT DEFAULT 0,
          bg_verify_price DECIMAL(10, 2) DEFAULT 25.00,
          billing_period_start DATETIME,
          billing_period_end DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY unique_admin_id (admin_id),
          UNIQUE KEY unique_organization_id (organization_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // Migration: Remove invalid Foreign Key if it exists
      try {
        await connection.execute(`ALTER TABLE admin_credits DROP FOREIGN KEY admin_credits_ibfk_1`);
      } catch (e) {
        // Ignore if FK doesn't exist
      }

      // Migration: Rename columns if they exist in old format
      try {
        await connection.execute(`ALTER TABLE admin_credits CHANGE COLUMN screening_credits screening_balance INT DEFAULT 0`);
        await connection.execute(`ALTER TABLE admin_credits CHANGE COLUMN short_screen_credits short_screen_balance INT DEFAULT 0`);
        await connection.execute(`ALTER TABLE admin_credits CHANGE COLUMN ai_assess_credits ai_assess_balance INT DEFAULT 0`);
        await connection.execute(`ALTER TABLE admin_credits CHANGE COLUMN bg_verify_credits bg_verify_balance INT DEFAULT 0`);
      } catch (e) {
        // Ignore if columns already renamed or don't exist
      }

      // Migration: Ensure new columns exist for existing tables
      try {
        // Try adding organization_id first
        await connection.execute(`ALTER TABLE admin_credits ADD COLUMN organization_id VARCHAR(36) NOT NULL`);
        await connection.execute(`ALTER TABLE admin_credits ADD UNIQUE KEY unique_organization_id (organization_id)`);
      } catch (e) {
        // Ignore "Duplicate column name" error (1060) or similar
        // console.log('Migration info (admin_credits):', e.message);
      }

      try {
        await connection.execute(`ALTER TABLE admin_credits ADD COLUMN company VARCHAR(255)`);
      } catch (e) { }

      try {
        // Remove payment-related columns if they exist
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS payment_due_date`);
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS amount_due`);
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS payment_status`);
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS payment_type`);
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS payment_amount`);
        await connection.execute(`ALTER TABLE admin_credits DROP COLUMN IF EXISTS notes`);
      } catch (e) { }
    }

    // 18. Admin Payments table (New)
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS admin_payments (
          id VARCHAR(36) PRIMARY KEY,
          organization_id VARCHAR(36) NOT NULL,
          admin_id VARCHAR(36),
          payment_type VARCHAR(50),
          amount DECIMAL(10,2),
          transaction_id VARCHAR(255),
          transaction_date DATETIME,
          remarks TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (organization_id) REFERENCES organizations(organizationId) ON DELETE CASCADE,
          INDEX idx_organization_id (organization_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 16. Job Visibility Settings table
    if (organizationId !== 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS job_visibility_settings (
          id VARCHAR(36) PRIMARY KEY,
          job_id VARCHAR(36) NOT NULL,
          show_title BOOLEAN DEFAULT 1,
          show_category BOOLEAN DEFAULT 1,
          show_experience BOOLEAN DEFAULT 1,
          show_openings BOOLEAN DEFAULT 1,
          show_ctc BOOLEAN DEFAULT 1,
          show_location BOOLEAN DEFAULT 1,
          show_work_mode BOOLEAN DEFAULT 1,
          show_job_type BOOLEAN DEFAULT 1,
          show_description BOOLEAN DEFAULT 1,
          show_skills BOOLEAN DEFAULT 1,
          show_deadline BOOLEAN DEFAULT 1,
          show_priority BOOLEAN DEFAULT 1,
          show_company BOOLEAN DEFAULT 1,
          show_education BOOLEAN DEFAULT 1,
          show_benefits BOOLEAN DEFAULT 1,
          show_tags BOOLEAN DEFAULT 1,
          show_work_shift BOOLEAN DEFAULT 1,
          show_notice_period BOOLEAN DEFAULT 1,
          show_publish_platforms BOOLEAN DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
          UNIQUE KEY unique_job_id (job_id),
          INDEX idx_job_id (job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 17. Job Candidates table
    if (organizationId === 'superadmin') {
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS job_candidates (
          id VARCHAR(36) PRIMARY KEY,
          job_id VARCHAR(36) NOT NULL,
          candidate_id VARCHAR(36) NOT NULL,
          status VARCHAR(50) DEFAULT 'applied',
          applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
          FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
          UNIQUE KEY unique_job_candidate (job_id, candidate_id),
          INDEX idx_job_id (job_id),
          INDEX idx_candidate_id (candidate_id),
          INDEX idx_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // 17. Courses table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS courses (
        id VARCHAR(36) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        subtitle VARCHAR(255),
        description TEXT,
        category VARCHAR(100),
        subcategory VARCHAR(100),
        level VARCHAR(50),
        language VARCHAR(50),
        price DECIMAL(10, 2),
        discount_price DECIMAL(10, 2),
        thumbnail VARCHAR(500),
        promo_video_url VARCHAR(500),
        duration VARCHAR(50),
        instructor_id VARCHAR(36),
        tags JSON,
        requirements JSON,
        learning_outcomes JSON,
        status VARCHAR(50) DEFAULT 'draft',
        post_date DATE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_category (category),
        INDEX idx_instructor (instructor_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 18. Course Sections table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS course_sections (
        id VARCHAR(36) PRIMARY KEY,
        course_id VARCHAR(36) NOT NULL,
        title VARCHAR(255) NOT NULL,
        order_index INT DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
        INDEX idx_course_id (course_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 19. Course Lectures table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS course_lectures (
        id VARCHAR(36) PRIMARY KEY,
        section_id VARCHAR(36) NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        video_url VARCHAR(500),
        duration VARCHAR(50),
        is_preview BOOLEAN DEFAULT FALSE,
        order_index INT DEFAULT 0,
        resources JSON,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (section_id) REFERENCES course_sections(id) ON DELETE CASCADE,
        INDEX idx_section_id (section_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 20. Course Enrollments table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS course_enrollments (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        course_id VARCHAR(36) NOT NULL,
        payment_id VARCHAR(100),
        progress_percentage DECIMAL(5, 2) DEFAULT 0,
        status VARCHAR(50) DEFAULT 'active',
        enrolled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME,
        UNIQUE KEY uniq_user_course (user_id, course_id),
        INDEX idx_user_id (user_id),
        INDEX idx_course_id (course_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 21. Lecture Progress table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS lecture_progress (
        id VARCHAR(36) PRIMARY KEY,
        enrollment_id VARCHAR(36) NOT NULL,
        lecture_id VARCHAR(36) NOT NULL,
        last_position INT DEFAULT 0,
        resource_url VARCHAR(500),
        is_completed BOOLEAN DEFAULT FALSE,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (enrollment_id) REFERENCES course_enrollments(id) ON DELETE CASCADE,
        UNIQUE KEY uniq_enrollment_lecture (enrollment_id, lecture_id),
        INDEX idx_enrollment_id (enrollment_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Migration: Add resource_url to lecture_progress if it doesn't exist
    try {
      await connection.execute(`ALTER TABLE lecture_progress ADD COLUMN resource_url VARCHAR(500) AFTER last_position`);
    } catch (e) {
      // Ignore if column already exists
    }

    // 22. Payments table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS payments (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        course_id VARCHAR(36) NOT NULL,
        amount DECIMAL(10, 2) NOT NULL,
        razorpay_order_id VARCHAR(100) NOT NULL,
        razorpay_payment_id VARCHAR(100),
        razorpay_signature VARCHAR(255),
        status ENUM('pending', 'paid', 'failed') DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_id (user_id),
        INDEX idx_course_id (course_id),
        INDEX idx_order_id (razorpay_order_id),
        INDEX idx_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    console.log(`✅ All verification tables created for database: ${organizationId || 'main'}`);
  } catch (error) {
    console.error('❌ Error creating tables:', error);
    throw error;
  } finally {
    connection.release();
  }
}

// ============================================================================
// DATA OPERATIONS (CRUD)
// ============================================================================

/**
 * Find one document matching the query
 * @param {Object} collection - Collection object with pool and table
 * @param {Object} query - Query object
 * @returns {Promise<Object|null>} Found document or null
 */
export async function findOne(collection, query) {
  const { pool, table } = collection;
  const connection = await pool.getConnection();

  try {
    const conditions = [];
    const values = [];

    for (const [key, value] of Object.entries(query)) {
      conditions.push(`\`${key}\` = ?`);
      values.push(value);
    }

    const sql = `SELECT * FROM \`${table}\` WHERE ${conditions.join(' AND ')} LIMIT 1`;
    const [rows] = await connection.execute(sql, values);
    return rows.length > 0 ? rows[0] : null;
  } catch (error) {
    console.error(`Error in findOne for table ${table}:`, error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Insert one document
 * @param {Object} collection - Collection object with pool and table
 * @param {Object} document - Document to insert
 * @returns {Promise<Object>} Insert result with insertedId
 */
export async function insertOne(collection, document) {
  const { pool, table } = collection;
  const connection = await pool.getConnection();

  try {
    if (!document.id) {
      document.id = uuidv4();
    }

    const sanitizedDoc = {};
    for (const [key, value] of Object.entries(document)) {
      sanitizedDoc[key] = value === undefined ? null : value;
    }

    const keys = Object.keys(sanitizedDoc);
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(sanitizedDoc);

    const sql = `INSERT INTO \`${table}\` (\`${keys.join('`, `')}\`) VALUES (${placeholders})`;
    await connection.execute(sql, values);

    return {
      insertedId: sanitizedDoc.id,
      insertId: sanitizedDoc.id
    };
  } catch (error) {
    console.error(`Error in insertOne for table ${table}:`, error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Update one document
 * @param {Object} collection - Collection object with pool and table
 * @param {Object} filter - Filter object
 * @param {Object} update - Update object (supports $set operator)
 * @returns {Promise<Object>} Update result with modifiedCount
 */
export async function updateOne(collection, filter, update) {
  const { pool, table } = collection;
  const connection = await pool.getConnection();

  try {
    const setFields = update.$set || update;
    const setClauses = [];
    const setValues = [];

    for (const [key, value] of Object.entries(setFields)) {
      if (value === undefined) continue;
      setClauses.push(`\`${key}\` = ?`);
      setValues.push(value === undefined ? null : value);
    }

    if (setClauses.length === 0) {
      return { modifiedCount: 0, matchedCount: 0 };
    }

    const whereClauses = [];
    const whereValues = [];

    for (const [key, value] of Object.entries(filter)) {
      if (key === '_id') {
        whereClauses.push('`id` = ?');
        whereValues.push(value);
      } else {
        whereClauses.push(`\`${key}\` = ?`);
        whereValues.push(value);
      }
    }

    const sql = `UPDATE \`${table}\` SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`;
    const [result] = await connection.execute(sql, [...setValues, ...whereValues]);

    return {
      modifiedCount: result.affectedRows,
      matchedCount: result.affectedRows
    };
  } catch (error) {
    console.error(`Error in updateOne for table ${table}:`, error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Delete one document
 * @param {Object} collection - Collection object with pool and table
 * @param {Object} filter - Filter object
 * @returns {Promise<Object>} Delete result with deletedCount
 */
export async function deleteOne(collection, filter) {
  const { pool, table } = collection;
  const connection = await pool.getConnection();

  try {
    const whereClauses = [];
    const values = [];

    for (const [key, value] of Object.entries(filter)) {
      if (key === '_id') {
        whereClauses.push('`id` = ?');
        values.push(value);
      } else {
        whereClauses.push(`\`${key}\` = ?`);
        values.push(value);
      }
    }

    const sql = `DELETE FROM \`${table}\` WHERE ${whereClauses.join(' AND ')}`;
    const [result] = await connection.execute(sql, values);

    return {
      deletedCount: result.affectedRows
    };
  } catch (error) {
    console.error(`Error in deleteOne for table ${table}:`, error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Find multiple documents
 * @param {Object} collection - Collection object with pool and table
 * @param {Object} query - Query object (supports operators like $gt, $lt, $in, etc.)
 * @returns {Promise<Array>} Array of found documents
 */
export async function find(collection, query = {}) {
  const { pool, table } = collection;
  const connection = await pool.getConnection();

  try {
    const conditions = [];
    const values = [];

    for (const [key, value] of Object.entries(query)) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        if (value.$gt) {
          conditions.push(`\`${key}\` > ?`);
          values.push(value.$gt);
        } else if (value.$lt) {
          conditions.push(`\`${key}\` < ?`);
          values.push(value.$lt);
        } else if (value.$gte) {
          conditions.push(`\`${key}\` >= ?`);
          values.push(value.$gte);
        } else if (value.$lte) {
          conditions.push(`\`${key}\` <= ?`);
          values.push(value.$lte);
        } else if (value.$ne) {
          conditions.push(`\`${key}\` != ?`);
          values.push(value.$ne);
        } else if (value.$in) {
          const placeholders = value.$in.map(() => '?').join(', ');
          conditions.push(`\`${key}\` IN (${placeholders})`);
          values.push(...value.$in);
        }
      } else {
        conditions.push(`\`${key}\` = ?`);
        values.push(value);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `SELECT * FROM \`${table}\` ${whereClause}`;
    const [rows] = await connection.execute(sql, values);

    return rows;
  } catch (error) {
    console.error(`Error in find for table ${table}:`, error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Normalize user object (convert _id to id)
 * @param {Object} user - User object
 * @returns {Object|null} Normalized user object
 */
export function normalizeUser(user) {
  if (!user) return null;
  return {
    ...user,
    _id: user.id || user._id,
    id: user.id || user._id
  };
}

// ============================================================================
// COLLECTION HELPERS
// ============================================================================

/**
 * Get organization name from organizations table
 * @param {string} organizationId - Organization UUID
 * @returns {Promise<string|null>} Organization name or null
 */
async function getOrganizationName(organizationId) {
  if (!organizationId || organizationId === 'default') {
    return null;
  }

  if (organizationId === 'superadmin') {
    return 'SuperAdmin';
  }

  try {
    const superAdminPool = await getDB('superadmin');
    let [rows] = await superAdminPool.execute(
      'SELECT name FROM organizations WHERE organizationId = ?',
      [organizationId]
    );

    if (rows.length === 0) {
      [rows] = await superAdminPool.execute(
        'SELECT name FROM organizations WHERE tenantId = ?',
        [organizationId]
      );
    }

    return rows.length > 0 ? rows[0].name : null;
  } catch (error) {
    console.error('Error fetching organization name:', error);
    return null;
  }
}

/**
 * Get collection helper - returns pool and table name
 * @param {string} organizationId - Organization ID
 * @param {string} tableName - Table name
 * @returns {Promise<Object>} Collection object with pool and table
 */
async function getCollection(organizationId, tableName) {
  const orgName = await getOrganizationName(organizationId);
  const dbPool = await getDB(organizationId, orgName);
  return { pool: dbPool, table: tableName };
}

// Export collection getters
export async function getUsersCollection(organizationId) {
  return await getCollection(organizationId, 'users');
}

export async function getCandidatesCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'candidates' };
}

export async function getCandidateVerificationStatusCollection(organizationId = 'superadmin') {
  const dbPool = await getDB(organizationId);
  return { pool: dbPool, table: 'candidate_verification_status' };
}

export async function getCandidatePaymentsCollection(organizationId = 'superadmin') {
  const dbPool = await getDB(organizationId);
  return { pool: dbPool, table: 'candidate_payments' };
}

export async function getCandidatePaymentMappingsCollection(organizationId = 'superadmin') {
  const dbPool = await getDB(organizationId);
  return { pool: dbPool, table: 'candidate_payment_mappings' };
}

export async function getServicePaymentsCollection(organizationId = 'superadmin') {
  const dbPool = await getDB(organizationId);
  return { pool: dbPool, table: 'service_payments' };
}

export async function getCandidateLoginCollection() {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'candidatelogin' };
}

export async function getVerificationsCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verifications' };
}

export async function getVerificationDocumentsCollection(organizationId) {
  return null; // Documents stored in MongoDB
}

export async function getVerificationIdentificationDetailsCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_identification_details' };
}

export async function getVerificationPersonalDetailsCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_personal_details' };
}

export async function getVerificationEducationCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_education' };
}

export async function getVerificationExperienceCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_experience' };
}

export async function getVerificationEmergencyContactsCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_emergency_contacts' };
}

export async function getVerificationCriminalCollection(organizationId) {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'verification_criminal' };
}

// Legacy collection getters (for backward compatibility)
export async function getRolesCollection(organizationId) {
  return await getCollection(organizationId, 'roles');
}

export async function getUserRolesCollection(organizationId) {
  return await getCollection(organizationId, 'user_roles');
}

export async function getPermissionsCollection(organizationId) {
  return await getCollection(organizationId, 'permissions');
}

export async function getRolePermissionsCollection(organizationId) {
  return await getCollection(organizationId, 'role_permissions');
}

export async function getJobsCollection(organizationId) {
  return await getCollection(organizationId, 'jobs');
}

export async function getJobVisibilitySettingsCollection(organizationId) {
  return await getCollection(organizationId, 'job_visibility_settings');
}

export async function getJobCandidatesCollection(organizationId) {
  return await getCollection(organizationId, 'job_candidates');
}

export async function getAdminCreditsCollection() {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'admin_credits' };
}

export async function getAdminPaymentsCollection() {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'admin_payments' };
}

export async function getVendorsCollection(organizationId) {
  return await getCollection(organizationId, 'vendors');
}

export async function getOrganizationsCollection() {
  const dbPool = await getDB('superadmin');
  return { pool: dbPool, table: 'organizations' };
}

export async function getLoginDB() {
  return await getDB('superadmin');
}

export async function getLoginUsersCollection() {
  return await getDB('superadmin');
}

// ============================================================================
// DEFAULT EXPORT
// ============================================================================

export default {
  connectDB,
  getDB,
  getDBByTenantId,
  closeDB,
  createOrganizationDatabase,
  getDatabaseName,
  // CRUD operations
  findOne,
  insertOne,
  updateOne,
  deleteOne,
  find,
  normalizeUser,
  // Collection getters
  getUsersCollection,
  getCandidatesCollection,
  getCandidateVerificationStatusCollection,
  getCandidatePaymentsCollection,
  getCandidatePaymentMappingsCollection,
  getServicePaymentsCollection,
  getCandidateLoginCollection,
  getVerificationsCollection,
  getVerificationDocumentsCollection,
  getVerificationIdentificationDetailsCollection,
  getVerificationPersonalDetailsCollection,
  getVerificationEducationCollection,
  getVerificationExperienceCollection,
  getVerificationEmergencyContactsCollection,
  getVerificationCriminalCollection,
};
