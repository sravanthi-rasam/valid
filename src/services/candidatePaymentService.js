import { v4 as uuidv4 } from 'uuid';
import { CandidatePayment } from '../models/CandidatePayment.js';
import { CandidatePaymentMapping } from '../models/CandidatePaymentMapping.js';
import { ServicePayment } from '../models/ServicePayment.js';
import { getVerificationsCollection, getCandidatesCollection } from '../db/index.js';
import { findOne, updateOne } from '../db/mysql.js';
import { setAppliedStatus } from './candidateVerificationStatusService.js';

/**
 * Create a new candidate payment
 * @param {Object} paymentData - Payment data
 * @param {string} paymentData.candidateId - Candidate ID
 * @param {number} paymentData.totalAmount - Total payment amount
 * @param {string} paymentData.paymentStatus - Payment status (pending, completed, failed)
 * @param {string} paymentData.paymentMethod - Payment method
 * @param {string} paymentData.transactionId - Transaction ID
 * @param {Array} paymentData.services - Array of services [{ serviceId, serviceType, serviceName, amount }]
 * @param {Array} paymentData.verifications - Array of verifications [{ verificationId, verificationType, amount }]
 * @param {string} organizationId - Organization ID (default: 'superadmin')
 * @returns {Promise<Object>} Created payment with mappings and services
 */
export async function createCandidatePayment(paymentData, organizationId = 'superadmin') {
  const {
    candidateId,
    totalAmount,
    paymentStatus = 'pending',
    paymentMethod = null,
    transactionId = null,
    paymentType = null,
    description = null,
    services = [],
    verifications = [],
  } = paymentData;

  // Generate random paymentId and orderId (especially for free payments)
  const generatePaymentId = () => `CPAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const generateOrderId = () => `ORD-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  
  // For free payments, generate both paymentId and orderId
  const paymentId = generatePaymentId();
  const orderId = totalAmount === 0 ? generateOrderId() : null;

  // 1. Create main payment record
  const payment = new CandidatePayment({
    payment_id: paymentId,
    order_id: orderId,
    total_amount: totalAmount,
    payment_status: paymentStatus,
    payment_method: paymentMethod,
    transaction_id: transactionId,
    payment_type: paymentType,
    description: description,
  });
  await payment.save(organizationId);

  // 2. Create payment-candidate mapping
  const mapping = new CandidatePaymentMapping({
    payment_id: payment.id,
    candidate_id: candidateId,
  });
  await mapping.save(organizationId);

  // 3. Create or update service payment record
  // Check if candidate already has a service_payment record (one record per candidate)
  let existingServicePayments = await ServicePayment.findByCandidateId(candidateId, organizationId);
  
  let servicePayment;
  if (existingServicePayments && existingServicePayments.length > 0) {
    // Update existing record - add new services to JSON array
    servicePayment = existingServicePayments[0];
    
    // Add new services to existing JSON array
    services.forEach(service => {
      servicePayment.addService(
        service.serviceId,
        service.serviceType, // 'course', 'webinar', 'podcast', 'event'
        service.serviceName || '',
        service.amount,
        service.purchaseDate || new Date()
      );
    });
    
    // Add new verifications to existing JSON array
    verifications.forEach(verification => {
      servicePayment.addVerification(
        verification.verificationId,
        verification.verificationType,
        verification.amount,
        verification.purchaseDate || new Date()
      );
    });
    
    // Note: We keep the original payment_id or update to latest
    // The service_payment record accumulates all services for the candidate
    await servicePayment.save(organizationId);
  } else {
    // Create new service payment record (first time for this candidate)
    servicePayment = new ServicePayment({
      payment_id: payment.id, // Reference to the payment
      candidate_id: candidateId,
      services: services.map(s => ({
        serviceId: s.serviceId,
        serviceType: s.serviceType,
        serviceName: s.serviceName || '',
        amount: parseFloat(s.amount),
        purchaseDate: s.purchaseDate ? (s.purchaseDate instanceof Date ? s.purchaseDate.toISOString() : s.purchaseDate) : new Date().toISOString(),
      })),
      verifications: verifications.map(v => ({
        verificationId: v.verificationId,
        verificationType: v.verificationType,
        amount: parseFloat(v.amount),
        purchaseDate: v.purchaseDate ? (v.purchaseDate instanceof Date ? v.purchaseDate.toISOString() : v.purchaseDate) : new Date().toISOString(),
      })),
    });
    await servicePayment.save(organizationId);
  }

  // 4. If this is a verification payment, update verification status and submitted_at
  if (paymentType === 'candidate_verification' && verifications.length > 0) {
    try {
      const verificationsCollection = await getVerificationsCollection(organizationId);
      const candidatesCollection = await getCandidatesCollection(organizationId);
      
      // Get the verification ID from the first verification (they all should have the same verificationId)
      const verificationId = verifications[0].verificationId;
      
      if (verificationId) {
        // Update verification record - set submitted_at
        const verification = await findOne(verificationsCollection, { id: verificationId });
        if (verification) {
          await updateOne(
            verificationsCollection,
            { id: verificationId },
            {
              submitted_at: new Date(),
              updated_at: new Date()
            }
          );
        }
        
        // Update candidate verification_status to 'submission_pending'
        await updateOne(
          candidatesCollection,
          { id: candidateId },
          {
            verification_status: 'submission_pending',
            updated_at: new Date()
          }
        );
      }
      
      // Update candidate verification status flags (education, experience, pvc)
      // Extract selectedItems and includeCriminal from paymentData
      const selectedItems = paymentData.selectedItems || [];
      const includeCriminal = paymentData.includeCriminal || false;
      
      await setAppliedStatus(candidateId, selectedItems, includeCriminal, organizationId);
    } catch (error) {
      // Log but don't fail the payment creation if verification update fails
      console.error('Warning: Could not update verification status after payment:', error.message);
    }
  }

  return {
    payment: payment.toJSON(),
    mapping: mapping.toJSON(),
    servicePayment: servicePayment.toJSON(),
  };
}

/**
 * Get all payments for a candidate
 * @param {string} candidateId - Candidate ID
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Array>} Array of payments with services
 */
export async function getCandidatePayments(candidateId, organizationId = 'superadmin') {
  // Get all payment mappings for candidate
  const mappings = await CandidatePaymentMapping.findByCandidateId(candidateId, organizationId);
  
  // Get all payments
  const payments = await Promise.all(
    mappings.map(mapping => CandidatePayment.findById(mapping.payment_id, organizationId))
  );
  
  // Get service payments
  const servicePayments = await ServicePayment.findByCandidateId(candidateId, organizationId);
  
  // Combine data
  return payments
    .filter(p => p !== null)
    .map(payment => {
      const mapping = mappings.find(m => m.payment_id === payment.id);
      const servicePayment = servicePayments.find(sp => sp.payment_id === payment.id);
      
      return {
        ...payment.toJSON(),
        candidateId: mapping?.candidate_id,
        services: servicePayment?.services || [],
        verifications: servicePayment?.verifications || [],
      };
    });
}

/**
 * Get payment by payment ID
 * @param {string} paymentId - Payment ID
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Payment with mappings and services
 */
export async function getPaymentById(paymentId, organizationId = 'superadmin') {
  const payment = await CandidatePayment.findById(paymentId, organizationId);
  if (!payment) return null;

  const mappings = await CandidatePaymentMapping.findByPaymentId(paymentId, organizationId);
  const servicePayments = await ServicePayment.findByPaymentId(paymentId, organizationId);

  return {
    ...payment.toJSON(),
    candidates: mappings.map(m => m.candidate_id),
    services: servicePayments.flatMap(sp => sp.services),
    verifications: servicePayments.flatMap(sp => sp.verifications),
  };
}

/**
 * Update payment status
 * @param {string} paymentId - Payment ID
 * @param {string} status - New status
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Updated payment
 */
export async function updatePaymentStatus(paymentId, status, organizationId = 'superadmin') {
  const payment = await CandidatePayment.findById(paymentId, organizationId);
  if (!payment) {
    throw new Error('Payment not found');
  }

  payment.payment_status = status;
  await payment.save(organizationId);

  return payment.toJSON();
}

/**
 * Get all service payments for a candidate (all courses, webinars, etc. in one record)
 * @param {string} candidateId - Candidate ID
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Object>} Service payment with all services in JSON
 */
export async function getCandidateServicePayments(candidateId, organizationId = 'superadmin') {
  const servicePayments = await ServicePayment.findByCandidateId(candidateId, organizationId);
  
  if (servicePayments.length === 0) {
    return {
      candidateId,
      services: [],
      verifications: [],
    };
  }

  // Combine all services from all service payment records
  const allServices = servicePayments.flatMap(sp => sp.services);
  const allVerifications = servicePayments.flatMap(sp => sp.verifications);

  return {
    candidateId,
    services: allServices,
    verifications: allVerifications,
    totalServices: allServices.length,
    totalVerifications: allVerifications.length,
  };
}

