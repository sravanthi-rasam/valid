import express from 'express';
import { body, validationResult } from 'express-validator';
import axios from 'axios';
import {
  initiateCandidateRegistration,
  verifyCandidateOTP,
  completeCandidateRegistration
} from '../services/candidateOTPService.js';
import { authenticateJWT } from '../middleware/authMiddleware.js';
import { createOrGetVerification, upsertVerificationIdentificationDetails, upsertVerificationIdentificationDetailsMongo } from '../services/verificationService.js';
const router = express.Router();
router.post('/initiate', [
  body('email').optional().isEmail().withMessage('If provided, email must be valid'),
  body('phoneNumber').optional().notEmpty().withMessage('If provided, phoneNumber cannot be empty')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, phoneNumber } = req.body;
    if (!email && !phoneNumber) {
      return res.status(400).json({ error: 'Either email or phoneNumber is required' });
    }
    if (email && phoneNumber) {
      return res.status(400).json({ error: 'Provide either email OR phoneNumber, not both' });
    }
    const result = await initiateCandidateRegistration(req.body);
    res.status(200).json(result);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Failed to initiate registration' });
  }
});
router.post('/verify-otp', [
  body('email').optional().isEmail().withMessage('If provided, email must be valid'),
  body('phoneNumber').optional().notEmpty().withMessage('If provided, phoneNumber cannot be empty'),
  body('otp').notEmpty().isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, phoneNumber } = req.body;
    if (!email && !phoneNumber) {
      return res.status(400).json({ error: 'Either email or phoneNumber is required' });
    }
    if (email && phoneNumber) {
      return res.status(400).json({ error: 'Provide either email OR phoneNumber, not both' });
    }
    const result = await verifyCandidateOTP(req.body);
    res.status(200).json(result);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Failed to verify OTP' });
  }
});
router.post('/complete-registration', [
  body('email').isEmail().withMessage('Valid email is required (needed for login)'),
  body('phoneNumber').optional().notEmpty().withMessage('If provided, phoneNumber cannot be empty'),
  body('name').notEmpty().withMessage('name is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('collegeName').optional().isString(),
  body('education').optional().isString(),
  body('address').optional().isString()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const result = await completeCandidateRegistration(req.body);
    res.status(201).json(result);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Failed to complete registration' });
  }
});
router.post(
  '/pan-verify',
  authenticateJWT,
  [
    body('panNumber')
      .notEmpty()
      .isLength({ min: 10, max: 10 })
      .withMessage('panNumber must be 10 characters'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      if (req.user?.userType !== 'CANDIDATE') {
        return res.status(403).json({ error: 'Only candidates can verify PAN' });
      }
      const { panNumber } = req.body;
      const apiKey = process.env.QUICKEKYC_API_KEY;
      const baseUrl = process.env.QUICKEKYC_BASE_URL || 'https://api.quickekyc.com/api/v1';
      if (!apiKey) {
        return res.status(500).json({ error: 'QUICKEKYC_API_KEY is not configured on server' });
      }
      const payload = {
        key: apiKey,
        id_number: panNumber,
      };
      let apiResponse;
      try {
        apiResponse = await axios.post(`${baseUrl}/pan/pan`, payload, {
          headers: { 'Content-Type': 'application/json' },
          timeout: 15000,
        });
      } catch (err) {
        const statusCode = err.response?.status || 500;
        const message = err.response?.data?.message || err.message || 'PAN verification failed';
        return res.status(statusCode).json({
          error: 'PAN verification failed',
          message,
          raw: err.response?.data || null,
        });
      }
      const apiData = apiResponse.data || {};
      const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
      const candidateId = req.user.id;
      const verification = await createOrGetVerification(organizationId, candidateId);
      const detailsPayload = {
        candidateId,
        identificationType: 'PAN',
        documentNumber: panNumber,
        fullName: apiData?.data?.full_name || null,
        dateOfBirth: apiData?.data?.dob || null,
        fatherName: apiData?.data?.father_name || null,
        address: apiData?.data?.address || null,
        photoUrl: null,
        verificationText: JSON.stringify(apiData),
        verifiedBy: null,
        verifiedAt: new Date().toISOString(),
        isVerified: apiData?.status === 'success',
      };
      const result = await upsertVerificationIdentificationDetails(
        organizationId,
        verification.id,
        candidateId,
        detailsPayload
      );
      return res.status(200).json({
        message: 'PAN verification completed',
        verificationId: verification.id,
        identificationId: result.id,
        apiResponse: apiData,
      });
    } catch (error) {
      console.error('PAN verification error:', error);
      res.status(500).json({ error: error.message || 'Failed to verify PAN' });
    }
  }
);
router.post(
  '/aadhaar-generate-otp',
  authenticateJWT,
  [
    body('aadharNumber')
      .notEmpty()
      .isLength({ min: 12, max: 12 })
      .withMessage('aadharNumber must be 12 digits'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      if (req.user?.userType !== 'CANDIDATE') {
        return res.status(403).json({ error: 'Only candidates can verify Aadhaar' });
      }
      const { aadharNumber } = req.body;
      const apiKey = process.env.QUICKEKYC_API_KEY;
      const baseUrl = process.env.QUICKEKYC_BASE_URL || 'https://api.quickekyc.com/api/v1';
      if (!apiKey) {
        return res.status(500).json({ error: 'QUICKEKYC_API_KEY is not configured on server' });
      }
      const payload = {
        key: apiKey,
        id_number: aadharNumber,
      };
      let apiResponse;
      try {
        apiResponse = await axios.post(`${baseUrl}/aadhaar-v2/generate-otp`, payload, {
          headers: { 'Content-Type': 'application/json' },
          timeout: 15000,
        });
      } catch (err) {
        const statusCode = err.response?.status || 500;
        const message = err.response?.data?.message || err.message || 'OTP generation failed';
        return res.status(statusCode).json({
          status: 'error',
          message,
          raw: err.response?.data || null,
        });
      }
      const apiData = apiResponse.data || {};
      if (apiData.status === 'success') {
        return res.status(200).json({
          status: 'success',
          message: 'OTP sent successfully.',
          request_id: apiData.request_id,
        });
      } else {
        return res.status(400).json({
          status: 'error',
          message: apiData.message || 'OTP generation failed.',
        });
      }
    } catch (error) {
      console.error('Aadhaar OTP generation error:', error);
      res.status(500).json({
        status: 'error',
        message: error.message || 'Failed to generate OTP'
      });
    }
  }
);
router.post(
  '/aadhaar-verify-otp',
  authenticateJWT,
  [
    body('otp')
      .notEmpty()
      .withMessage('OTP is required'),
    body('request_id')
      .notEmpty()
      .withMessage('request_id is required'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      if (req.user?.userType !== 'CANDIDATE') {
        return res.status(403).json({ error: 'Only candidates can verify Aadhaar' });
      }
      const { otp, request_id } = req.body;
      const apiKey = process.env.QUICKEKYC_API_KEY;
      const baseUrl = process.env.QUICKEKYC_BASE_URL || 'https://api.quickekyc.com/api/v1';
      if (!apiKey) {
        return res.status(500).json({ error: 'QUICKEKYC_API_KEY is not configured on server' });
      }
      const payload = {
        key: apiKey,
        request_id: request_id,
        otp: otp,
      };
      let apiResponse;
      try {
        apiResponse = await axios.post(`${baseUrl}/aadhaar-v2/submit-otp`, payload, {
          headers: { 'Content-Type': 'application/json' },
          timeout: 15000,
        });
      } catch (err) {
        const statusCode = err.response?.status || 500;
        const message = err.response?.data?.message || err.message || 'Aadhaar verification failed';
        return res.status(statusCode).json({
          status: 'error',
          message,
          raw: err.response?.data || null,
        });
      }
      const apiData = apiResponse.data || {};
      if (apiData.status === 'success') {
        const filteredData = { ...apiData.data };
        delete filteredData.zip_data;
        const organizationId = req.user.tenantId === 'superadmin' ? 'superadmin' : req.user.tenantId;
        const candidateId = req.user.id;
        const verification = await createOrGetVerification(organizationId, candidateId);
        const aadharNumber = filteredData.aadhaar_number || '';
        const detailsPayload = {
          candidateId,
          identificationType: 'AADHAAR',
          documentNumber: aadharNumber,
          fullName: filteredData.full_name || null,
          dateOfBirth: filteredData.dob || null,
          fatherName: filteredData.father_name || null,
          address: filteredData.address || filteredData.state || null,
          photoUrl: filteredData.profile_image ? `data:image/jpeg;base64,${filteredData.profile_image}` : null,
          verificationText: JSON.stringify({ ...filteredData, request_id: apiData.request_id }),
          verifiedBy: null,
          verifiedAt: new Date().toISOString(),
          isVerified: true,
        };
        const result = await upsertVerificationIdentificationDetailsMongo(
          organizationId,
          verification.id,
          candidateId,
          detailsPayload
        );
        return res.status(200).json({
          status: 'success',
          message: 'Aadhaar verification completed',
          verificationId: verification.id,
          identificationId: result.id,
          data: filteredData,
        });
      } else {
        return res.status(400).json({
          status: 'error',
          message: apiData.message || 'Verification failed.',
        });
      }
    } catch (error) {
      console.error('Aadhaar verification error:', error);
      res.status(500).json({
        status: 'error',
        message: error.message || 'Failed to verify Aadhaar'
      });
    }
  }
);
export default router;