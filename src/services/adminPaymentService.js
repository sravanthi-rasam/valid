import { AdminPayment } from '../models/AdminPayment.js';

/**
 * Create a new admin payment
 * @param {Object} paymentData - Payment data
 * @param {string} paymentData.organizationId - Organization ID
 * @param {number} paymentData.amount - Payment amount
 * @param {string} paymentData.paymentStatus - Payment status
 * @param {string} paymentData.paymentMethod - Payment method
 * @param {string} paymentData.transactionId - Transaction ID
 * @param {string} paymentData.description - Description
 * @param {string} paymentData.paymentType - Payment type
 * @returns {Promise<Object>} Created payment
 */
export async function createAdminPayment(paymentData) {
  const {
    organizationId,
    amount,
    paymentStatus = 'pending',
    paymentMethod = null,
    transactionId = null,
    description = null,
    paymentType = null,
  } = paymentData;

  const payment = new AdminPayment({
    organization_id: organizationId,
    payment_id: `APAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    amount: amount,
    payment_status: paymentStatus,
    payment_method: paymentMethod,
    transaction_id: transactionId,
    description: description,
    payment_type: paymentType,
  });

  await payment.save();
  return payment.toJSON();
}

/**
 * Get all payments for an organization
 * @param {string} organizationId - Organization ID
 * @returns {Promise<Array>} Array of payments
 */
export async function getAdminPaymentsByOrganization(organizationId) {
  const payments = await AdminPayment.findByOrganizationId(organizationId);
  return payments.map(p => p.toJSON());
}

/**
 * Get all admin payments
 * @param {Object} filters - Filter options
 * @returns {Promise<Array>} Array of payments
 */
export async function getAllAdminPayments(filters = {}) {
  const payments = await AdminPayment.findAll(filters);
  return payments.map(p => p.toJSON());
}

/**
 * Get payment by payment ID
 * @param {string} paymentId - Payment ID
 * @returns {Promise<Object>} Payment
 */
export async function getAdminPaymentById(paymentId) {
  const payment = await AdminPayment.findById(paymentId);
  return payment ? payment.toJSON() : null;
}

/**
 * Update payment status
 * @param {string} paymentId - Payment ID
 * @param {string} status - New status
 * @returns {Promise<Object>} Updated payment
 */
export async function updateAdminPaymentStatus(paymentId, status) {
  const payment = await AdminPayment.findById(paymentId);
  if (!payment) {
    throw new Error('Payment not found');
  }

  payment.payment_status = status;
  await payment.save();

  return payment.toJSON();
}

