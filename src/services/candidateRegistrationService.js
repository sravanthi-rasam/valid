import { v4 as uuidv4 } from 'uuid';
import { getCandidatesCollection, getCandidateLoginCollection } from '../db/index.js';
import { findOne, insertOne, updateOne } from '../db/mysql.js';
import { getOrganizationContext } from '../utils/organizationResolver.js';
import { ensureCandidateLogin, DEFAULT_CANDIDATE_PASSWORD } from './candidateAccountService.js';

function mapCandidateRecord(candidate, organizationContext, scope) {
  return {
    id: candidate.id,
    name: candidate.name,
    email: candidate.email,
    phoneNumber: candidate.phone_number,
    status: candidate.status,
    notes: candidate.notes,
    organizationId: organizationContext?.organizationId || null,
    scope
  };
}

async function upsertCandidateRecord(candidatesCollection, payload) {
  const now = new Date();
  const existing = await findOne(candidatesCollection, { email: payload.email });

  if (existing) {
    const updates = {};
    if (payload.name && payload.name !== existing.name) updates.name = payload.name;
    if (payload.phoneNumber && payload.phoneNumber !== existing.phone_number) updates.phone_number = payload.phoneNumber;
    if (payload.status && payload.status !== existing.status) updates.status = payload.status;
    if (payload.notes !== undefined && payload.notes !== existing.notes) updates.notes = payload.notes;

    if (Object.keys(updates).length > 0) {
      updates.updated_at = now;
      await updateOne(candidatesCollection, { id: existing.id }, { $set: updates });
      return { ...existing, ...updates };
    }

    return existing;
  }

  const candidateRecord = {
    id: uuidv4(),
    name: payload.name,
    email: payload.email,
    phone_number: payload.phoneNumber || null,
    vendor_id: null,
    client_id: null,
    status: payload.status || 'active',
    notes: payload.notes || null,
    created_at: now,
    updated_at: now
  };

  await insertOne(candidatesCollection, candidateRecord);
  return candidateRecord;
}

export async function registerCandidateSelf(payload) {
  const { organizationId, name, email, phoneNumber, status, notes } = payload;
  if (!name || !email) {
    throw new Error('name and email are required');
  }

  let organizationContext = null;
  let targetOrganizationId = 'superadmin'; // Global candidates stored in superadmin DB
  let loginTenantId = 'superadmin'; // Candidate login uses superadmin tenant
  let scope = 'global';

  if (organizationId) {
    organizationContext = await getOrganizationContext(organizationId);
    targetOrganizationId = organizationContext.organizationId;
    loginTenantId = organizationContext.tenantId;
    scope = 'organization';
  }

  const candidatesCollection = await getCandidatesCollection(targetOrganizationId);
  
  const candidateRecord = await upsertCandidateRecord(candidatesCollection, {
    name,
    email,
    phoneNumber,
    status,
    notes
  });

  // For global candidates, create login in superadmin candidatelogin table
  if (!organizationId) {
    const candidateLoginCollection = await getCandidateLoginCollection();
    await ensureCandidateLogin(candidateLoginCollection, candidateRecord);
  }

  return {
    candidate: mapCandidateRecord(candidateRecord, organizationContext, scope),
    organization: organizationContext
      ? {
          organizationId: organizationContext.organizationId,
          tenantId: organizationContext.tenantId,
          name: organizationContext.name
        }
      : null,
    login: {
      username: candidateRecord.email,
      password: DEFAULT_CANDIDATE_PASSWORD,
      tenantId: loginTenantId,
      loginUrl: '/auth/candidate/login'
    },
    scope
  };
}


