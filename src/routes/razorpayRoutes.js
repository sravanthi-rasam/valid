import express from 'express';
import { authenticateJWT } from '../middleware/authMiddleware.js';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import { createCandidatePayment } from '../services/candidatePaymentService.js';
import { getCandidatesCollection } from '../db/index.js';
import { findOne } from '../db/mysql.js';
import { setAppliedStatus, setReverificationStatus, getVerificationStatus } from '../services/candidateVerificationStatusService.js';
const router = express.Router();
const getRazorpayCredentials = () => {
  const keyId = (process.env.RAZORPAY_KEY_ID || 'rzp_test_dAILQsE3i9BA6L').trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET ? process.env.RAZORPAY_KEY_SECRET.trim() : null;
  return { keyId, keySecret };
};
(() => {
  const { keyId, keySecret } = getRazorpayCredentials();
  const isTestKey = keyId.startsWith('rzp_test_');
  const isLiveKey = keyId.startsWith('rzp_live_');
  if (keySecret && keySecret !== 'your_razorpay_secret_key' && keySecret !== 'test_secret_key') {
    console.log('✅ Razorpay configured:', {
      keyId: keyId.substring(0, 12) + '...',
      environment: isTestKey ? 'TEST' : isLiveKey ? 'LIVE' : 'UNKNOWN',
      secretLength: keySecret.length
    });
  } else {
    console.warn('⚠️  Razorpay not fully configured:', {
      keyId: keyId.substring(0, 12) + '...',
      environment: isTestKey ? 'TEST' : isLiveKey ? 'LIVE' : 'UNKNOWN',
      secretConfigured: 'NO - Please set RAZORPAY_KEY_SECRET in Backend-Auth/.env'
    });
  }
})();
const initializeRazorpay = (keyId, keySecret) => {
  if (!keySecret || keySecret === 'your_razorpay_secret_key' || keySecret === 'test_secret_key') {
    return null;
  }
  try {
    return new Razorpay({
      key_id: keyId,
      key_secret: keySecret
    });
  } catch (error) {
    console.error('❌ Failed to initialize Razorpay:', error);
    return null;
  }
};
router.post(
  '/create-order',
  authenticateJWT,
  async (req, res) => {
    try {
      const userType = req.user?.userType || req.user?.user_type;
      const userTypeUpper = userType ? String(userType).toUpperCase() : '';
      if (userTypeUpper !== 'CANDIDATE') {
        return res.status(403).json({
          success: false,
          error: 'Only candidates can create payment orders'
        });
      }
      const { amount, candidateId, selectedItems = [], includeCriminal = false } = req.body;
      const organizationId = req.user.tenantId || 'superadmin';
      const authenticatedCandidateId = req.user.id;
      if (candidateId && candidateId !== authenticatedCandidateId) {
        return res.status(403).json({
          success: false,
          error: 'You can only create orders for yourself'
        });
      }
      const finalCandidateId = candidateId || authenticatedCandidateId;
      const finalAmount = amount || 1;
      const candidatesCollection = await getCandidatesCollection(organizationId);
      const candidate = await findOne(candidatesCollection, { id: finalCandidateId });
      if (!candidate) {
        return res.status(404).json({
          success: false,
          error: 'Candidate not found'
        });
      }
      const { keyId, keySecret } = getRazorpayCredentials();
      if (!keySecret || keySecret === 'your_razorpay_secret_key' || keySecret === 'test_secret_key') {
        return res.status(500).json({
          success: false,
          error: 'Razorpay is not configured. Please set RAZORPAY_KEY_SECRET in Backend-Auth/.env file'
        });
      }
      const isTestKey = keyId.startsWith('rzp_test_');
      const isLiveKey = keyId.startsWith('rzp_live_');
      if (!isTestKey && !isLiveKey) {
        console.warn('⚠️  RAZORPAY_KEY_ID format is unusual. Expected format: rzp_test_... or rzp_live_...');
      }
      console.log('🔑 Using Razorpay credentials:', {
        keyId: keyId.substring(0, 12) + '...',
        keyIdLength: keyId.length,
        keySecretLength: keySecret ? keySecret.length : 0,
        environment: isTestKey ? 'TEST' : isLiveKey ? 'LIVE' : 'UNKNOWN',
        secretConfigured: keySecret ? 'Yes' : 'No'
      });
      const razorpay = initializeRazorpay(keyId, keySecret);
      if (!razorpay) {
        return res.status(500).json({
          success: false,
          error: 'Razorpay is not initialized. Please check your RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Backend-Auth/.env file'
        });
      }
      const timestamp = Date.now().toString();
      const shortCandidateId = finalCandidateId.substring(0, 8).replace(/-/g, '');
      const shortTimestamp = timestamp.slice(-8);
      const receipt = `VFY_${shortCandidateId}_${shortTimestamp}`;
      const options = {
        amount: finalAmount * 100,
        currency: 'INR',
        receipt: receipt,
        notes: {
          candidateId: finalCandidateId,
          selectedItems: JSON.stringify(selectedItems),
          includeCriminal: includeCriminal.toString(),
          paymentType: 'candidate_verification'
        }
      };
      console.log('🔄 Creating Razorpay order with options:', {
        amount: options.amount,
        currency: options.currency,
        receipt: options.receipt,
        candidateId: finalCandidateId
      });
      const order = await razorpay.orders.create(options);
      if (!order || !order.id) {
        throw new Error('Razorpay order creation failed: Invalid order response');
      }
      console.log('✅ Razorpay order created successfully:', {
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        status: order.status,
        receipt: order.receipt,
        createdAt: order.created_at
      });
      res.json({
        success: true,
        data: {
          orderId: order.id,
          amount: finalAmount,
          currency: order.currency || 'INR',
          receipt: order.receipt,
          candidateId: finalCandidateId,
          selectedItems,
          includeCriminal,
          orderStatus: order.status,
          orderAmount: order.amount,
          razorpayKeyId: keyId
        }
      });
    } catch (error) {
      console.error('❌ Error creating Razorpay order:', error);
      const razorpayError = error.error || {};
      const errorDescription = razorpayError.description || error.description || error.message;
      const errorCode = razorpayError.code || error.statusCode;
      console.error('Razorpay Error Details:', {
        statusCode: error.statusCode,
        errorCode: errorCode,
        description: errorDescription,
        fullError: JSON.stringify(error, null, 2)
      });
      let userMessage = 'Failed to create payment order';
      if (error.statusCode === 401) {
        userMessage = 'Razorpay authentication failed. Please check your RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Backend-Auth/.env file. Make sure they match and are from the same Razorpay account (both test or both live).';
      } else if (errorDescription) {
        userMessage = errorDescription;
      }
      res.status(500).json({
        success: false,
        error: userMessage,
        details: process.env.NODE_ENV === 'development' ? {
          statusCode: error.statusCode,
          errorCode: errorCode,
          description: errorDescription,
          hint: error.statusCode === 401 ? 'Check that RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET match and are from the same Razorpay account' : undefined
        } : undefined
      });
    }
  }
);
router.post(
  '/verify-payment',
  authenticateJWT,
  async (req, res) => {
    try {
      const userType = req.user?.userType || req.user?.user_type;
      const userTypeUpper = userType ? String(userType).toUpperCase() : '';
      if (userTypeUpper !== 'CANDIDATE') {
        return res.status(403).json({
          success: false,
          error: 'Only candidates can verify payments'
        });
      }
      const {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        amount,
        candidateId,
        selectedItems = [],
        includeCriminal = false,
        verificationId
      } = req.body;
      const organizationId = req.user.tenantId || 'superadmin';
      const authenticatedCandidateId = req.user.id;
      if (candidateId && candidateId !== authenticatedCandidateId) {
        return res.status(403).json({
          success: false,
          error: 'You can only verify payments for yourself'
        });
      }
      const finalCandidateId = candidateId || authenticatedCandidateId;
      const { keyId, keySecret } = getRazorpayCredentials();
      if (!keySecret || keySecret === 'test_secret_key' || keySecret === 'your_razorpay_secret_key') {
        return res.status(500).json({
          success: false,
          error: 'Razorpay is not configured. Please set RAZORPAY_KEY_SECRET in Backend-Auth/.env file'
        });
      }
      const text = `${razorpayOrderId}|${razorpayPaymentId}`;
      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(text)
        .digest('hex');
      if (generatedSignature !== razorpaySignature) {
        return res.status(400).json({
          success: false,
          error: 'Invalid payment signature'
        });
      }
      const verifications = selectedItems.map(item => ({
        verificationId: verificationId,
        verificationType: item,
        amount: parseFloat(amount) || 0
      }));
      if (includeCriminal) {
        verifications.push({
          verificationId: verificationId,
          verificationType: 'criminal',
          amount: parseFloat(amount) || 0
        });
      }
      const paymentData = {
        candidateId: finalCandidateId,
        totalAmount: parseFloat(amount) || 0,
        paymentStatus: 'completed',
        paymentMethod: 'razorpay',
        transactionId: razorpayPaymentId,
        paymentType: 'candidate_verification',
        description: 'Verification application payment',
        order_id: razorpayOrderId,
        services: [],
        verifications: verifications,
        selectedItems: selectedItems,
        includeCriminal: includeCriminal
      };
      const result = await createCandidatePayment(paymentData, organizationId);
      await setAppliedStatus(finalCandidateId, selectedItems, includeCriminal, organizationId);
      const currentStatus = await getVerificationStatus(finalCandidateId, organizationId);
      if (currentStatus && currentStatus.fullyverify_status === 1) {
        await setReverificationStatus(finalCandidateId, organizationId);
      }
      res.json({
        success: true,
        message: 'Payment verified and recorded successfully',
        data: {
          paymentId: result.paymentId,
          orderId: razorpayOrderId,
          transactionId: razorpayPaymentId
        }
      });
    } catch (error) {
      console.error('❌ Error verifying Razorpay payment:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Failed to verify payment'
      });
    }
  }
);
export default router;