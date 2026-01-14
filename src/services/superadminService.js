import { 
  getOrganizationsCollection, 
  getUsersCollection, 
  getRolesCollection, 
  getUserRolesCollection, 
  getCandidatesCollection, 
  getVerificationsCollection, 
  getJobsCollection, 
  getAdminCreditsCollection 
} from '../db/index.js';
import { find, findOne, updateOne } from '../db/mysql.js';
// Helper to generate human-readable candidate codes (CAN001, CAN002, ...)
async function generateCandidateCode(candidatesCollection) {
  const connection = await candidatesCollection.pool.getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT candidate_code FROM candidates WHERE candidate_code IS NOT NULL ORDER BY candidate_code DESC LIMIT 1'
    );
    if (!rows.length || !rows[0].candidate_code) {
      return 'CAN001';
    }
    const last = rows[0].candidate_code; // e.g. CAN010
    const num = parseInt(last.replace(/^CAN/, ''), 10) || 0;
    const next = num + 1;
    return `CAN${next.toString().padStart(3, '0')}`;
  } finally {
    connection.release();
  }
}

/**
 * Get all admins across all organizations
 * Returns complete admin data from all organization databases
 */
export async function getAllAdmins() {
  try {
    const organizationsCollection = await getOrganizationsCollection();
    const orgConnection = await organizationsCollection.pool.getConnection();
    let organizations = [];
    try {
      const [rows] = await orgConnection.execute(
        'SELECT organizationId, name FROM `organizations` WHERE organizationId NOT IN (?, ?)',
        ['superadmin', 'candidate']
      );
      organizations = rows;
    } finally {
      orgConnection.release();
    }
    
    const allAdmins = [];

    // Include Superadmin tenant separately
    await collectAdminsForOrganization({
      organizationId: 'superadmin',
      organizationName: 'Super Admin',
    }, allAdmins);
    
    // Iterate through each organization
    for (const org of organizations) {
      try {
        await collectAdminsForOrganization({
          organizationId: org.organizationId,
          organizationName: org.name,
        }, allAdmins);
      } catch (error) {
        console.error(`Error fetching admins for organization ${org.organizationId}:`, error);
        // Continue with next organization even if one fails
      }
    }
    
    return allAdmins;
  } catch (error) {
    console.error('Error fetching all admins:', error);
    throw error;
  }
}

async function collectAdminsForOrganization(org, allAdmins) {
  const organizationId = org.organizationId;
  const organizationName = org.organizationName;
  
  try {
    const usersCollection = await getUsersCollection(organizationId);
    const rolesCollection = await getRolesCollection(organizationId);
    const userRolesCollection = await getUserRolesCollection(organizationId);
    
    // Find ADMIN role
    const adminRole = await findOne(rolesCollection, { name: 'ADMIN' });
    if (!adminRole) {
      return; // No ADMIN role in this organization
    }
    
    // Find all users with ADMIN role
    const userRoles = await find(userRolesCollection, { role_id: adminRole.id });
    const adminUserIds = userRoles.map(ur => ur.user_id);
    
    if (adminUserIds.length === 0) {
      return; // No users with ADMIN role
    }
    
    // Fetch admin users
    for (const userId of adminUserIds) {
      const user = await findOne(usersCollection, { id: userId });
      if (user) {
        allAdmins.push({
          id: user.id,
          username: user.username,
          name: user.name,
          email: user.email,
          phoneNumber: user.phone_number,
          status: user.status,
          role: 'ADMIN',
          organizationId,
          organizationName,
          tenantId: organizationId,
          createdAt: user.created_at,
          updatedAt: user.updated_at
        });
      }
    }
  } catch (error) {
    console.error(`Error collecting admins for ${organizationId}:`, error);
    throw error;
  }
}

/**
 * Get all candidates (currently from superadmin database only)
 * Returns complete candidate data from the `superadmin.candidates` table.
 * @param {boolean} includeDeleted - If true, includes soft deleted candidates
 */
export async function getAllCandidates(includeDeleted = false) {
  try {
    const candidatesCollection = await getCandidatesCollection('superadmin');
    const includeDeletedFlag = Boolean(includeDeleted);

    const rows = await find(candidatesCollection, {});
    const allCandidates = [];

    for (const candidate of rows) {
      if (!includeDeletedFlag && candidate.is_deleted) {
        continue;
      }

      // Ensure candidate_code exists
      let candidateCode = candidate.candidate_code;
      if (!candidateCode) {
        candidateCode = await generateCandidateCode(candidatesCollection);
        await updateOne(
          candidatesCollection,
          { id: candidate.id },
          { candidate_code: candidateCode, updated_at: new Date() }
        );
      }

      allCandidates.push({
        id: candidate.id,
        candidateCode,
        name: candidate.name || '',
        email: candidate.email || '',
        mobile: candidate.mobile || candidate.phone_number || '',
        digitalCV: candidate.digital_cv || '',
        verificationStatus: candidate.verification_status || 'not_submitted',
        credits: 0, // TODO: Calculate from credits table if needed
        status: candidate.status || 'active',
        lastLogin: candidate.last_login || null,
        organizationId: 'superadmin',
        organizationName: 'Superadmin',
        createdAt: candidate.created_at,
        updatedAt: candidate.updated_at,
        isDeleted: candidate.is_deleted || false,
        deletedAt: candidate.deleted_at || null
      });
    }

    return allCandidates;
  } catch (error) {
    console.error('Error fetching all candidates:', error);
    throw error;
  }
}

/**
 * Get all admins and candidates in a single call
 */
export async function getAllAdminsAndCandidates() {
  try {
    const [admins, candidates] = await Promise.all([
      getAllAdmins(),
      getAllCandidates()
    ]);
    
    return {
      admins,
      candidates,
      totalAdmins: admins.length,
      totalCandidates: candidates.length
    };
  } catch (error) {
    console.error('Error fetching all admins and candidates:', error);
    throw error;
  }
}

/**
 * Get dashboard statistics for superadmin
 */
export async function getDashboardStats() {
  try {
    const organizationsCollection = await getOrganizationsCollection();
    const orgConnection = await organizationsCollection.pool.getConnection();
    let organizations = [];
    try {
      const [rows] = await orgConnection.execute(
        'SELECT organizationId, name FROM `organizations`'
      );
      organizations = rows;
    } finally {
      orgConnection.release();
    }

    // 1. Total Users (SUPERADMIN_USER) - count from superadmin database only
    let totalUsers = 0;
    try {
      const superadminUsers = await getUsersCollection('superadmin');
      // Count all SUPERADMIN_USER type users (don't filter by is_deleted as it may not exist)
      const allUsers = await find(superadminUsers, { user_type: 'SUPERADMIN_USER' });
      totalUsers = allUsers ? allUsers.length : 0;
    } catch (error) {
      console.error('Error counting superadmin users:', error);
    }

    // 2. Active Admins (B2B) - Count one admin per B2B organization with active status
    // Only count B2B admins, NOT superadmin sub-users
    // Use same logic as getAdminOrganizations - one admin per organization
    let activeAdmins = 0;
    try {
      // Get organizations with is_active=true (exclude superadmin and candidate)
      const orgConnection2 = await organizationsCollection.pool.getConnection();
      try {
        const [orgRows] = await orgConnection2.execute(
          'SELECT organizationId, is_active, status FROM `organizations` WHERE organizationId NOT IN (?, ?) AND is_active = TRUE',
          ['superadmin', 'candidate']
        );
        
        for (const orgRow of orgRows) {
          try {
            const usersCollection = await getUsersCollection(orgRow.organizationId);
            const rolesCollection = await getRolesCollection(orgRow.organizationId);
            const userRolesCollection = await getUserRolesCollection(orgRow.organizationId);
            
            // Find ADMIN role
            const adminRole = await findOne(rolesCollection, { name: 'ADMIN' });
            if (adminRole) {
              // Find users with ADMIN role (get first one, as there should be one admin per org)
              const userRoles = await find(userRolesCollection, { role_id: adminRole.id });
              if (userRoles && userRoles.length > 0) {
                // Get the first admin user for this organization
                const adminUser = await findOne(usersCollection, { id: userRoles[0].user_id });
                
                // Count if admin user exists and is active
                // Also check organization status as fallback
                const userStatus = adminUser?.status || orgRow.status;
                const isActive = userStatus && userStatus.toLowerCase() === 'active';
                
                if (isActive && adminUser) {
                  // Ensure this is not a SUPERADMIN_USER (safety check)
                  const userType = adminUser.user_type || adminUser.userType;
                  if (userType !== 'SUPERADMIN_USER') {
                    activeAdmins += 1; // Count one admin per organization
                  }
                }
              }
            }
          } catch (error) {
            console.error(`Error counting admins for ${orgRow.organizationId}:`, error);
          }
        }
      } finally {
        orgConnection2.release();
      }
    } catch (error) {
      console.error('Error counting active admins:', error);
    }

    // 3. Credits Sold - sum of all credits allocated to admins
    let creditsSold = 0;
    try {
      const adminCreditsCollection = await getAdminCreditsCollection();
      const creditsConnection = await adminCreditsCollection.pool.getConnection();
      try {
        const [rows] = await creditsConnection.execute(
          `SELECT 
            SUM(screening_balance * screening_price) +
            SUM(short_screen_balance * short_screen_price) +
            SUM(ai_assess_balance * ai_assess_price) +
            SUM(bg_verify_balance * bg_verify_price) as total
          FROM admin_credits`
        );
        creditsSold = rows[0]?.total || 0;
      } finally {
        creditsConnection.release();
      }
    } catch (error) {
      console.error('Error calculating credits sold:', error);
    }

    // 4. Active Jobs - count from superadmin database (jobs are stored there)
    let activeJobs = 0;
    try {
      const jobsCollection = await getJobsCollection('superadmin');
      const jobs = await find(jobsCollection, { job_status: 'Active' });
      activeJobs = jobs ? jobs.length : 0;
    } catch (error) {
      console.error('Error counting active jobs:', error);
    }

    // 5. Verifications Pending - count from candidates table verification_status field
    // Count all candidates with pending verification statuses across all organizations
    let verificationsPending = 0;
    // Count from superadmin candidates
    try {
      const candidatesCollection = await getCandidatesCollection('superadmin');
      const candidates = await find(candidatesCollection, {
        verification_status: { $in: ['pending', 'not_submitted', 'submission_pending', 'full_verification_pending'] },
        is_deleted: false
      });
      verificationsPending += candidates ? candidates.length : 0;
    } catch (error) {
      console.error('Error counting verifications in superadmin:', error);
    }
    // Count from all organizations
    for (const org of organizations) {
      if (org.organizationId === 'superadmin' || org.organizationId === 'candidate') {
        continue;
      }
      try {
        const candidatesCollection = await getCandidatesCollection(org.organizationId);
        const candidates = await find(candidatesCollection, {
          verification_status: { $in: ['pending', 'not_submitted', 'submission_pending', 'full_verification_pending'] },
          is_deleted: false
        });
        verificationsPending += candidates ? candidates.length : 0;
      } catch (error) {
        console.error(`Error counting verifications for ${org.organizationId}:`, error);
      }
    }

    // 6. Courses, Events, Webinars (not implemented yet, return 0)
    const totalCourses = 0;
    const totalEvents = 0;
    const totalWebinars = 0;

    return {
      totalUsers,
      activeAdmins,
      creditsSold: Math.round(creditsSold),
      verificationsPending,
      activeJobs,
      totalCourses,
      totalEvents,
      totalWebinars
    };
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    throw error;
  }
}

/**
 * Soft delete a candidate
 */
export async function softDeleteCandidate(candidateId) {
  try {
    const organizationsCollection = await getOrganizationsCollection();
    const orgConnection = await organizationsCollection.pool.getConnection();
    let organizations = [];
    try {
      const [rows] = await orgConnection.execute(
        'SELECT organizationId, name FROM `organizations`'
      );
      organizations = rows;
    } finally {
      orgConnection.release();
    }

    // Try to find and soft delete candidate in superadmin database first
    try {
      const candidatesCollection = await getCandidatesCollection('superadmin');
      const candidate = await findOne(candidatesCollection, { id: candidateId });
      if (candidate) {
        const { updateOne } = await import('../db/mysql.js');
        await updateOne(
          candidatesCollection,
          { id: candidateId },
          {
            is_deleted: true,
            deleted_at: new Date(),
            updated_at: new Date()
          }
        );
        return { message: 'Candidate soft deleted successfully' };
      }
    } catch (error) {
      console.error('Error soft deleting candidate in superadmin:', error);
    }

    // Try to find and soft delete in organization databases
    for (const org of organizations) {
      try {
        const candidatesCollection = await getCandidatesCollection(org.organizationId);
        const candidate = await findOne(candidatesCollection, { id: candidateId });
        if (candidate) {
          const { updateOne } = await import('../db/mysql.js');
          await updateOne(
            candidatesCollection,
            { id: candidateId },
            {
              is_deleted: true,
              deleted_at: new Date(),
              updated_at: new Date()
            }
          );
          return { message: 'Candidate soft deleted successfully' };
        }
      } catch (error) {
        console.error(`Error soft deleting candidate in ${org.organizationId}:`, error);
      }
    }

    throw new Error('Candidate not found');
  } catch (error) {
    console.error('Error soft deleting candidate:', error);
    throw error;
  }
}

/**
 * Restore a soft deleted candidate
 */
export async function restoreCandidate(candidateId) {
  try {
    const organizationsCollection = await getOrganizationsCollection();
    const orgConnection = await organizationsCollection.pool.getConnection();
    let organizations = [];
    try {
      const [rows] = await orgConnection.execute(
        'SELECT organizationId, name FROM `organizations`'
      );
      organizations = rows;
    } finally {
      orgConnection.release();
    }

    // Try to find and restore candidate in superadmin database first
    try {
      const candidatesCollection = await getCandidatesCollection('superadmin');
      const candidate = await findOne(candidatesCollection, { id: candidateId });
      if (candidate && candidate.is_deleted) {
        const { updateOne } = await import('../db/mysql.js');
        await updateOne(
          candidatesCollection,
          { id: candidateId },
          {
            is_deleted: false,
            deleted_at: null,
            updated_at: new Date()
          }
        );
        return { message: 'Candidate restored successfully' };
      }
    } catch (error) {
      console.error('Error restoring candidate in superadmin:', error);
    }

    // Try to find and restore in organization databases
    for (const org of organizations) {
      try {
        const candidatesCollection = await getCandidatesCollection(org.organizationId);
        const candidate = await findOne(candidatesCollection, { id: candidateId });
        if (candidate && candidate.is_deleted) {
          const { updateOne } = await import('../db/mysql.js');
          await updateOne(
            candidatesCollection,
            { id: candidateId },
            {
              is_deleted: false,
              deleted_at: null,
              updated_at: new Date()
            }
          );
          return { message: 'Candidate restored successfully' };
        }
      } catch (error) {
        console.error(`Error restoring candidate in ${org.organizationId}:`, error);
      }
    }

    throw new Error('Candidate not found or not deleted');
  } catch (error) {
    console.error('Error restoring candidate:', error);
    throw error;
  }
}

/**
 * Toggle user status (activate/deactivate)
 * Works for both SUPERADMIN_USER and ADMIN users
 * @param {string} userId - The user ID
 * @param {string} organizationId - The organization ID
 * @param {boolean} isActive - The desired active status (true = active, false = inactive)
 */
export async function toggleUserStatus(userId, organizationId, isActive) {
  try {
    const usersCollection = await getUsersCollection(organizationId);
    const organizationsCollection = await getOrganizationsCollection();
    const adminCreditsCollection = await getAdminCreditsCollection();
    const user = await findOne(usersCollection, { id: userId });
    
    if (!user) {
      throw new Error('User not found');
    }
    
    // Use the provided isActive value to determine status
    const newStatus = isActive ? 'active' : 'inactive';
    
    await updateOne(
      usersCollection,
      { id: userId },
      {
        status: newStatus,
        updated_at: new Date()
      }
    );

    let organization = null;
    try {
      const orgConnection = await organizationsCollection.pool.getConnection();
      try {
        const [orgRows] = await orgConnection.execute(
          'SELECT * FROM `organizations` WHERE organizationId = ?',
          [organizationId]
        );
        organization = orgRows.length > 0 ? orgRows[0] : null;
        
        // Update organization is_active field in database
        if (organizationId !== 'superadmin' && organization) {
          const isActiveDbValue = isActive ? 1 : 0; // Use the isActive parameter directly
          await orgConnection.execute(
            'UPDATE `organizations` SET is_active = ?, updated_at = ? WHERE organizationId = ?',
            [isActiveDbValue, new Date(), organizationId]
          );
          // Refresh organization data after update
          const [updatedRows] = await orgConnection.execute(
            'SELECT * FROM `organizations` WHERE organizationId = ?',
            [organizationId]
          );
          if (updatedRows.length > 0) {
            organization = updatedRows[0];
          } else {
            organization = null;
          }
        }
      } finally {
        orgConnection.release();
      }
    } catch (error) {
      console.error(`Error updating organization status for ${organizationId}:`, error);
    }

    let creditsRecord = null;
    try {
      creditsRecord = await findOne(adminCreditsCollection, { organization_id: organizationId });
    } catch (error) {
      console.error(`Error fetching credits for ${organizationId}:`, error);
    }

    // Use the isActive parameter directly for the response (this is what was requested)
    // For superadmin, we don't have an organization record, so use the parameter value
    const isActiveValue = organizationId === 'superadmin' 
      ? isActive
      : isActive; // Always use the parameter value that was sent
    
    const adminPayload = {
      id: organization?.id || null,
      organizationId,
      company: organization?.name || '',
      email: organization?.email || '',
      phoneNumber: organization?.phoneNumber || '',
      status: newStatus,
      userId: userId,
      isActive: isActiveValue, // Use the isActive parameter directly
      isSubscribed: organization?.is_subscribed ? Boolean(organization.is_subscribed) : (creditsRecord ? Boolean(creditsRecord.payment_done) : false),
      createdAt: organization?.createdAt || organization?.created_at || null,
      updatedAt: new Date().toISOString(),
    };

    const creditsPayload = creditsRecord
      ? {
          id: creditsRecord.id,
          organizationId: creditsRecord.organization_id,
          company: creditsRecord.company,
          screeningBalance: creditsRecord.screening_balance,
          screeningPrice: Number(creditsRecord.screening_price),
          shortScreenBalance: creditsRecord.short_screen_balance,
          shortScreenPrice: Number(creditsRecord.short_screen_price),
          aiAssessBalance: creditsRecord.ai_assess_balance,
          aiAssessPrice: Number(creditsRecord.ai_assess_price),
          bgVerifyBalance: creditsRecord.bg_verify_balance,
          bgVerifyPrice: Number(creditsRecord.bg_verify_price),
          totalUsed: creditsRecord.total_used || 0,
          createdAt: creditsRecord.created_at,
          updatedAt: creditsRecord.updated_at,
        }
      : null;

    const paymentPayload = creditsRecord
      ? {
          id: creditsRecord.id,
          organizationId: creditsRecord.organization_id,
          company: creditsRecord.company,
          paymentDone: Boolean(creditsRecord.payment_done),
          transactionId: creditsRecord.transaction_id || null,
          transactionDate: creditsRecord.transaction_date,
          createdAt: creditsRecord.created_at,
          updatedAt: creditsRecord.updated_at,
        }
      : null;
    
    return {
      message: `User ${newStatus === 'active' ? 'activated' : 'deactivated'} successfully`,
      admin: adminPayload,
      credits: creditsPayload,
      payment: paymentPayload
    };
  } catch (error) {
    console.error('Error toggling user status:', error);
    throw error;
  }
}
