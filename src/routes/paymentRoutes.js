import express from 'express';
import { authenticateJWT, requireSuperAdmin } from '../middleware/authMiddleware.js';
import { getPaymentStatistics } from '../services/paymentStatsService.js';
import { getAllPayments } from '../services/paymentListService.js';
import { createCandidatePayment, getCandidatePayments, getPaymentById, updatePaymentStatus, getCandidateServicePayments } from '../services/candidatePaymentService.js';
import { createAdminPayment, getAdminPaymentsByOrganization, getAllAdminPayments, getAdminPaymentById, updateAdminPaymentStatus } from '../services/adminPaymentService.js';
import { createPaymentOrder, verifyPaymentSignature } from '../services/paymentService.js';
const router = express.Router();
router.get(
  '/statistics',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const organizationId = req.user.tenantId || 'superadmin';
      const stats = await getPaymentStatistics(organizationId);
      res.json({ success: true, data: stats });
    } catch (error) {
      console.error('Error fetching payment statistics:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch payment statistics'
      });
    }
  }
);
router.get(
  '/',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const organizationId = req.user.tenantId || 'superadmin';
      const filters = {
        status: req.query.status,
        source: req.query.source,
        category: req.query.category,
        dateFrom: req.query.dateFrom,
        dateTo: req.query.dateTo,
        search: req.query.search,
      };
      const payments = await getAllPayments(organizationId, filters);
      res.json({ success: true, data: payments });
    } catch (error) {
      console.error('Error fetching all payments:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch payments'
      });
    }
  }
);
router.post(
  '/candidate',
  authenticateJWT,
  async (req, res) => {
    try {
      if (req.user?.userType !== 'CANDIDATE') {
        return res.status(403).json({
          success: false,
          error: 'Only candidates can create payments'
        });
      }
      const organizationId = req.user.tenantId || 'superadmin';
      const paymentData = req.body;
      const candidateId = paymentData.candidateId || req.user.id;
      if (candidateId !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'You can only create payments for yourself'
        });
      }
      paymentData.candidateId = candidateId;
      const result = await createCandidatePayment(paymentData, organizationId);
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      console.error('Error creating candidate payment:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to create candidate payment'
      });
    }
  }
);
router.get(
  '/candidate/:candidateId',
  authenticateJWT,
  async (req, res) => {
    try {
      const { candidateId } = req.params;
      const organizationId = req.user.tenantId || 'superadmin';
      const payments = await getCandidatePayments(candidateId, organizationId);
      res.json({ success: true, data: payments });
    } catch (error) {
      console.error('Error fetching candidate payments:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch candidate payments'
      });
    }
  }
);
router.get(
  '/candidate/:candidateId/services',
  authenticateJWT,
  async (req, res) => {
    try {
      const { candidateId } = req.params;
      const organizationId = req.user.tenantId || 'superadmin';
      const servicePayments = await getCandidateServicePayments(candidateId, organizationId);
      res.json({ success: true, data: servicePayments });
    } catch (error) {
      console.error('Error fetching candidate service payments:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch candidate service payments'
      });
    }
  }
);
router.get(
  '/:paymentId',
  authenticateJWT,
  async (req, res) => {
    try {
      const { paymentId } = req.params;
      const organizationId = req.user.tenantId || 'superadmin';
      const payment = await getPaymentById(paymentId, organizationId);
      if (!payment) {
        return res.status(404).json({
          success: false,
          error: 'Payment not found'
        });
      }
      res.json({ success: true, data: payment });
    } catch (error) {
      console.error('Error fetching payment:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch payment'
      });
    }
  }
);
router.put(
  '/:paymentId/status',
  authenticateJWT,
  async (req, res) => {
    try {
      const { paymentId } = req.params;
      const { status } = req.body;
      const organizationId = req.user.tenantId || 'superadmin';
      if (!status) {
        return res.status(400).json({
          success: false,
          error: 'Status is required'
        });
      }
      const payment = await updatePaymentStatus(paymentId, status, organizationId);
      res.json({ success: true, data: payment });
    } catch (error) {
      console.error('Error updating payment status:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to update payment status'
      });
    }
  }
);
router.post(
  '/admin',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const paymentData = req.body;
      if (!paymentData.organizationId) {
        return res.status(400).json({
          success: false,
          error: 'Organization ID is required'
        });
      }
      const payment = await createAdminPayment(paymentData);
      res.status(201).json({ success: true, data: payment });
    } catch (error) {
      console.error('Error creating admin payment:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to create admin payment'
      });
    }
  }
);
router.get(
  '/admin',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const filters = req.query || {};
      const payments = await getAllAdminPayments(filters);
      res.json({ success: true, data: payments });
    } catch (error) {
      console.error('Error fetching admin payments:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch admin payments'
      });
    }
  }
);
router.get(
  '/admin/organization/:organizationId',
  authenticateJWT,
  requireSuperAdmin,
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const payments = await getAdminPaymentsByOrganization(organizationId);
      res.json({ success: true, data: payments });
    } catch (error) {
      console.error('Error fetching organization payments:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to fetch organization payments'
      });
    }
  }
);

// --- General Course Payment Routes ---

/**
 * Create Payment Order
 */
router.post('/create-order', async (req, res) => {
  try {
    const organizationId = req.tenantId || 'superadmin';
    const result = await createPaymentOrder(organizationId, req.body);
    res.status(201).json(result);
  } catch (error) {
    console.error('Error creating payment order:', error);
    res.status(400).json({
      success: false,
      error: error.message || 'Failed to create order',
      details: error.description || null
    });
  }
});

/**
 * Verify Payment
 */
router.post('/verify', async (req, res) => {
  try {
    const organizationId = req.tenantId || 'superadmin';
    const result = await verifyPaymentSignature(organizationId, req.body);
    res.status(200).json(result);
  } catch (error) {
    console.error('Error verifying payment:', error);
    res.status(400).json({
      success: false,
      error: error.message || 'Failed to verify payment',
      details: error.details || null
    });
  }
});

export default router;