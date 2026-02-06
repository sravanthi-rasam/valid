/**
 * Test: Login as superadmin -> Get roles -> Pick ADMIN role id -> Create new admin -> Add credits -> Admin login.
 * Run: node test-create-admin-and-credits.js
 * Ensure Superadmin+Candidate service is running on BASE_URL (default http://localhost:5000).
 * Ensure Backend-Admin is running on ADMIN_URL (default http://localhost:5001) for the admin login step.
 */

const BASE_URL = process.env.BASE_URL || 'http://localhost:5000';
const ADMIN_URL = process.env.ADMIN_URL || 'http://localhost:5001';

function logApi(method, url, payload = null) {
  console.log('\n--- API Call ---');
  console.log(`${method} ${url}`);
  if (payload !== null) console.log('Payload:', JSON.stringify(payload, null, 2));
}

function logResponse(status, data) {
  console.log('Status:', status);
  console.log('Response:', JSON.stringify(data, null, 2));
}

async function run() {
  let accessToken;
  let organizationId;

  // 1. Login as superadmin and get access token
  const loginPayload = { username: 'superadmin@exe.in', password: 'Admin@123' };
  logApi('POST', `${BASE_URL}/auth/login`, loginPayload);
  console.log('Headers: Content-Type: application/json, x-tenant-id: superadmin');

  const loginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-tenant-id': 'superadmin' },
    body: JSON.stringify(loginPayload),
  });
  const loginData = await loginRes.json().catch(() => ({}));
  logResponse(loginRes.status, loginData);

  if (!loginRes.ok) throw new Error(`Login failed: ${loginRes.status} ${JSON.stringify(loginData)}`);
  accessToken = loginData.accessToken;
  if (!accessToken) throw new Error('No accessToken in login response');

  // 2. Get roles and select ADMIN role id (from superadmin)
  logApi('GET', `${BASE_URL}/roles`);
  console.log('Headers: Authorization: Bearer <token>');

  const rolesRes = await fetch(`${BASE_URL}/roles`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const rolesData = await rolesRes.json().catch(() => ({}));
  logResponse(rolesRes.status, rolesData);

  if (!rolesRes.ok) throw new Error(`Roles failed: ${rolesRes.status} ${JSON.stringify(rolesData)}`);
  const adminRole = (rolesData.roles || []).find((r) => r.name === 'ADMIN' && r.tenantId === 'superadmin');
  if (!adminRole) throw new Error('ADMIN role not found. Available: ' + JSON.stringify((rolesData.roles || []).map((r) => ({ name: r.name, tenantId: r.tenantId }))));
  const adminRoleId = adminRole.id;

  // 3. Create new admin (organization + admin user)
  const organizationName = 'TestOrg1';
  const email = 'admin.test@example.com';
  const phoneNumber = '9876543210';
  const createPayload = { organizationName, email, phoneNumber, roleId: adminRoleId };
  logApi('POST', `${BASE_URL}/auth/create-admin`, createPayload);
  console.log('Headers: Content-Type: application/json, Authorization: Bearer <token>');

  const createRes = await fetch(`${BASE_URL}/auth/create-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(createPayload),
  });
  const createData = await createRes.json().catch(() => ({}));
  logResponse(createRes.status, createData);

  if (!createRes.ok) throw new Error(`Create admin failed: ${createRes.status} ${JSON.stringify(createData)}`);
  organizationId = createData.organizationId;
  if (!organizationId) throw new Error('No organizationId in create-admin response');

  // 4. Add credits for the new admin (organizationId)
  const creditsBody = {
    screeningBalance: 100,
    screeningPrice: 1.5,
    shortScreenBalance: 100,
    shortScreenPrice: 1.0,
    aiAssessBalance: 50,
    aiAssessPrice: 2.0,
    bgVerifyBalance: 50,
    bgVerifyPrice: 3.0,
  };
  logApi('PUT', `${BASE_URL}/auth/admins/${organizationId}/credits`, creditsBody);
  console.log('Headers: Content-Type: application/json, Authorization: Bearer <token>');

  const creditsRes = await fetch(`${BASE_URL}/auth/admins/${organizationId}/credits`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(creditsBody),
  });
  const creditsData = await creditsRes.json().catch(() => ({}));
  logResponse(creditsRes.status, creditsData);

  if (!creditsRes.ok) throw new Error(`Add credits failed: ${creditsRes.status} ${JSON.stringify(creditsData)}`);

  // 5. Admin login (Backend-Admin) using tenantId from create-admin response
  const tenantId = createData.tenantId;
  const adminLoginPayload = { username: email, password: createData.defaultPassword };
  logApi('POST', `${ADMIN_URL}/auth/login`, adminLoginPayload);
  console.log(`Headers: Content-Type: application/json, x-tenant-id: ${tenantId}`);

  const adminLoginRes = await fetch(`${ADMIN_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
    },
    body: JSON.stringify(adminLoginPayload),
  });
  const adminLoginData = await adminLoginRes.json().catch(() => ({}));
  logResponse(adminLoginRes.status, adminLoginData);

  if (!adminLoginRes.ok) {
    console.error(`Admin login failed. tenantId from superadmin create-admin: ${tenantId}`);
    throw new Error(`Admin login failed: ${adminLoginRes.status} ${JSON.stringify(adminLoginData)}`);
  }
  console.log('   Admin login OK, accessToken received');

  console.log('\n--- Done ---');
  console.log('organizationId:', organizationId);
  console.log('tenantId:', tenantId);
  console.log('email:', email);
  console.log('defaultPassword:', createData.defaultPassword);
}

run().catch((e) => {
  const cause = e.cause && (e.cause.code || e.cause.errors);
  if (e.message && e.message.includes('fetch failed') && (e.cause?.code === 'ECONNREFUSED' || (Array.isArray(e.cause?.errors) && e.cause.errors.some((err) => err?.code === 'ECONNREFUSED')))) {
    console.error('\nConnection refused. Is the Superadmin + Candidate service running?');
    console.error(`Start it with: cd Backend-Superadmin-Candidate && npm run dev`);
    console.error(`Expected URL: ${BASE_URL}`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
