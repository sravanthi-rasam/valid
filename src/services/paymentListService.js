import { CandidatePayment } from '../models/CandidatePayment.js';
import { AdminPayment } from '../models/AdminPayment.js';
import { CandidatePaymentMapping } from '../models/CandidatePaymentMapping.js';
import { ServicePayment } from '../models/ServicePayment.js';
import { getCandidatesCollection, getOrganizationsCollection } from '../db/mysql.js';
import { findOne } from '../db/mysql.js';

/**
 * Get all payments (both candidate and admin payments)
 * @param {string} organizationId - Organization ID (default: 'superadmin')
 * @param {Object} filters - Optional filters (status, source, category, dateFrom, dateTo)
 * @returns {Promise<Array>} Array of all payments with formatted data
 */
export async function getAllPayments(organizationId = 'superadmin', filters = {}) {
  // Get all candidate payments
  const candidatePayments = await CandidatePayment.findAll({}, organizationId);
  
  // Get all admin payments
  const adminPayments = await AdminPayment.findAll({});
  
  // Get all payment mappings to link payments to candidates
  const allMappings = await CandidatePaymentMapping.findAll({}, organizationId);
  
  // Get all service payments to get service details
  const allServicePayments = await ServicePayment.findAll({}, organizationId);
  
  // Get candidates collection for candidate info
  const candidatesCollection = await getCandidatesCollection(organizationId);
  
  // Get organizations collection for admin info
  const organizationsCollection = await getOrganizationsCollection();
  
  // Build a map of payment_id -> candidate_id
  const paymentToCandidateMap = {};
  allMappings.forEach(mapping => {
    paymentToCandidateMap[mapping.payment_id] = mapping.candidate_id;
  });
  
  // Build a map of payment_id -> service payment details
  const paymentToServiceMap = {};
  allServicePayments.forEach(sp => {
    const services = Array.isArray(sp.services) ? sp.services : JSON.parse(sp.services || '[]');
    const verifications = Array.isArray(sp.verifications) ? sp.verifications : JSON.parse(sp.verifications || '[]');
    
    // Get the first service for category and title
    const firstService = services[0];
    const firstVerification = verifications[0];
    
    paymentToServiceMap[sp.payment_id] = {
      services,
      verifications,
      categoryKey: firstService?.serviceType || (firstVerification ? 'verification' : 'unknown'),
      contentTitle: firstService?.serviceName || firstVerification?.verificationType || 'Multiple Services',
    };
  });
  
  // Format candidate payments
  const formattedCandidatePayments = await Promise.all(
    candidatePayments.map(async (payment) => {
      const candidateId = paymentToCandidateMap[payment.id];
      const serviceInfo = paymentToServiceMap[payment.id] || {};
      
      // Get candidate info
      let candidateInfo = null;
      if (candidateId) {
        const candidate = await findOne(candidatesCollection, { id: candidateId });
        if (candidate) {
          candidateInfo = {
            id: candidate.id,
            name: candidate.name || 'Unknown Candidate',
            email: candidate.email || '',
            phone: candidate.phone_number || '',
          };
        }
      }
      
      // Determine source and category
      const hasServices = serviceInfo.services && serviceInfo.services.length > 0;
      const hasVerifications = serviceInfo.verifications && serviceInfo.verifications.length > 0;
      
      let source = 'candidate-service';
      if (hasVerifications && !hasServices) {
        source = 'candidate-verification';
      } else if (hasServices && hasVerifications) {
        source = 'candidate-service'; // Default to service if both exist
      }
      
      return {
        id: payment.id,
        transactionId: payment.transaction_id || payment.payment_id,
        amount: parseFloat(payment.total_amount || 0),
        paymentMethod: payment.payment_method || 'N/A',
        paymentStatus: payment.payment_status || 'pending',
        transactionDate: payment.created_at,
        source: source,
        categoryKey: serviceInfo.categoryKey || 'unknown',
        contentTitle: serviceInfo.contentTitle || payment.description || 'Payment',
        payerName: candidateInfo?.name || 'Unknown Candidate',
        payerEmail: candidateInfo?.email || '',
        payerIdentifier: candidateId || '',
        organizationId: null,
        organizationName: null,
        organizationEmail: null,
        type: 'candidate',
      };
    })
  );
  
  // Format admin payments
  const formattedAdminPayments = await Promise.all(
    adminPayments.map(async (payment) => {
      // Get organization info
      let orgInfo = null;
      if (payment.organization_id) {
        const org = await findOne(organizationsCollection, { id: payment.organization_id });
        if (org) {
          orgInfo = {
            id: org.id,
            name: org.name || 'Unknown Organization',
            email: org.email || '',
          };
        }
      }
      
      return {
        id: payment.id,
        transactionId: payment.transaction_id || payment.payment_id,
        amount: parseFloat(payment.amount || 0),
        paymentMethod: payment.payment_method || 'N/A',
        paymentStatus: payment.payment_status || 'pending',
        transactionDate: payment.created_at,
        source: 'admin',
        categoryKey: payment.payment_type || 'credits',
        contentTitle: payment.description || 'Admin Credit Purchase',
        payerName: orgInfo?.name || payment.organization_id || 'Unknown Organization',
        payerEmail: orgInfo?.email || '',
        payerIdentifier: payment.organization_id || '',
        organizationId: payment.organization_id,
        organizationName: orgInfo?.name || null,
        organizationEmail: orgInfo?.email || null,
        type: 'admin',
      };
    })
  );
  
  // Combine all payments
  let allPayments = [...formattedCandidatePayments, ...formattedAdminPayments];
  
  // Apply filters
  if (filters.status && filters.status !== 'all') {
    allPayments = allPayments.filter(p => p.paymentStatus === filters.status);
  }
  
  if (filters.source && filters.source !== 'all') {
    allPayments = allPayments.filter(p => p.source === filters.source);
  }
  
  if (filters.category && filters.category !== 'ALL') {
    allPayments = allPayments.filter(p => p.categoryKey === filters.category.toLowerCase());
  }
  
  if (filters.dateFrom) {
    const dateFrom = new Date(filters.dateFrom);
    allPayments = allPayments.filter(p => new Date(p.transactionDate) >= dateFrom);
  }
  
  if (filters.dateTo) {
    const dateTo = new Date(filters.dateTo);
    dateTo.setHours(23, 59, 59, 999); // End of day
    allPayments = allPayments.filter(p => new Date(p.transactionDate) <= dateTo);
  }
  
  if (filters.search) {
    const searchLower = filters.search.toLowerCase();
    allPayments = allPayments.filter(p => 
      p.payerName?.toLowerCase().includes(searchLower) ||
      p.payerEmail?.toLowerCase().includes(searchLower) ||
      p.transactionId?.toLowerCase().includes(searchLower) ||
      p.contentTitle?.toLowerCase().includes(searchLower)
    );
  }
  
  // Sort by date (newest first)
  allPayments.sort((a, b) => new Date(b.transactionDate) - new Date(a.transactionDate));
  
  return allPayments;
}

