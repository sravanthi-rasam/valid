import { getOrganizationsCollection } from '../db/index.js';
import { findOne } from '../db/mysql.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fetch organization context (tenant + metadata) using UUID or tenant slug.
 */
export async function getOrganizationContext(identifier) {
  if (!identifier || typeof identifier !== 'string') {
    throw new Error('organizationId is required');
  }

  const trimmed = identifier.trim();
  const organizationsCollection = await getOrganizationsCollection();

  const queries = [];
  if (UUID_REGEX.test(trimmed)) {
    queries.push({ organizationId: trimmed });
    queries.push({ tenantId: trimmed });
  } else {
    queries.push({ tenantId: trimmed });
    queries.push({ organizationId: trimmed });
  }

  let organization = null;
  for (const query of queries) {
    organization = await findOne(organizationsCollection, query);
    if (organization) {
      break;
    }
  }

  if (!organization) {
    throw new Error(`Organization not found for identifier: ${identifier}`);
  }

  return {
    id: organization.id,
    organizationId: organization.organizationId,
    tenantId: organization.tenantId,
    name: organization.name,
    email: organization.email,
    phoneNumber: organization.phoneNumber,
    status: organization.status,
    createdAt: organization.createdAt,
    updatedAt: organization.updatedAt
  };
}

/**
 * Convenience helper to resolve tenantId from identifier.
 */
export async function resolveTenantId(identifier) {
  const context = await getOrganizationContext(identifier);
  return context.tenantId;
}

/**
 * Convenience helper to resolve organizationId (UUID) from identifier.
 * Use this for database operations - database selection should be based on organizationId, not tenantId.
 */
export async function resolveOrganizationId(identifier) {
  const context = await getOrganizationContext(identifier);
  if (context.tenantId === 'superadmin') {
    return 'superadmin';
  }
  if (context.tenantId === 'candidate') {
    return 'candidate';
  }
  return context.organizationId;
}

