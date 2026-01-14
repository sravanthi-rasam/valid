/**
 * Extract tenant ID from subdomain
 * Example: client1.yourdomain.com -> client1
 *          superadmin.localhost -> superadmin
 *          localhost -> default
 */
export function extractTenantFromHost(host) {
  if (!host) {
    return 'default';
  }
  
  // Remove port if present
  const hostname = host.split(':')[0].toLowerCase();
  
  // Extract subdomain (everything before the first dot)
  const parts = hostname.split('.');
  
  // Check for superadmin subdomain (e.g., superadmin.localhost)
  if (parts.length > 1 && parts[0] === 'superadmin') {
    return 'superadmin';
  }
  
  // Check for localhost or 127.0.0.1 (without subdomain)
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'default';
  }
  
  // If there's a subdomain, use it as tenant ID
  if (parts.length > 1) {
    return parts[0];
  }
  
  // Default tenant
  return 'default';
}

/**
 * Middleware to extract tenant from subdomain and add to request
 * Also checks for X-Tenant-ID header as override (useful for localhost testing)
 */
export function tenantExtractorMiddleware(req, res, next) {
  // Check for explicit tenant ID header first (allows override for localhost)
  const headerTenantId = req.headers['x-tenant-id'];
  
  let tenantId;
  if (headerTenantId) {
    tenantId = headerTenantId.toLowerCase();
  } else {
    const host = req.headers.host || req.headers['x-forwarded-host'];
    tenantId = extractTenantFromHost(host);
  }
  
  // Add tenant ID to request headers for use in routes
  req.headers['x-tenant-id'] = tenantId;
  req.tenantId = tenantId;
  
  next();
}

