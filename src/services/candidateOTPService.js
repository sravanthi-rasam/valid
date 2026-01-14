import { v4 as uuidv4 } from 'uuid';
import { getCandidatesCollection, getCandidateLoginCollection } from '../db/index.js';
import { findOne, insertOne, updateOne } from '../db/mysql.js';
import { ensureCandidateLogin } from './candidateAccountService.js';
import { sendOTPEmail } from './emailService.js';
import { sendOTPSMS } from './smsService.js';

/**
 * Generate 6-digit OTP
 */
function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Step 1: Initiate registration - check if registered, generate OTP if not
 * Only for global candidates (superadmin database)
 * Accepts either email OR phoneNumber (not both required)
 */
export async function initiateCandidateRegistration(payload) {
  const { email, phoneNumber } = payload;
  
  // Validate that exactly one is provided (not both, not neither)
  if (!email && !phoneNumber) {
    throw new Error('Either email or phoneNumber is required');
  }
  if (email && phoneNumber) {
    throw new Error('Provide either email OR phoneNumber, not both');
  }

  // Only support global candidates in superadmin database
  const candidatesCollection = await getCandidatesCollection('superadmin');
  
  let candidate = null;
  let searchField = null;
  let searchValue = null;
  
  // Find candidate by email or phone number
  if (email) {
    candidate = await findOne(candidatesCollection, { email });
    searchField = 'email';
    searchValue = email;
  } else if (phoneNumber) {
    candidate = await findOne(candidatesCollection, { phone_number: phoneNumber });
    searchField = 'phoneNumber';
    searchValue = phoneNumber;
  }
  
  if (candidate) {
    // Candidate exists - check if registered
    if (candidate.is_registered) {
      // Already registered - return login prompt
      return {
        isRegistered: true,
        message: 'Candidate already registered. Please login with password.',
        email: candidate.email,
        phoneNumber: candidate.phone_number,
        loginUrl: '/auth/candidate/login',
        tenantId: 'superadmin'
      };
    } else {
      // Not registered - update missing field if provided, generate new OTP
      const updates = {};
      if (email && !candidate.email) {
        updates.email = email;
      }
      if (phoneNumber && !candidate.phone_number) {
        updates.phone_number = phoneNumber;
      }
      
      const otp = generateOTP();
      const otpExpiresAt = new Date();
      otpExpiresAt.setMinutes(otpExpiresAt.getMinutes() + 10); // OTP valid for 10 minutes
      
      updates.otp = otp;
      updates.otp_expires_at = otpExpiresAt;
      updates.updated_at = new Date();
      
      await updateOne(candidatesCollection, { id: candidate.id }, { $set: updates });
      
      // Send OTP via email or SMS
      let otpSent = false;
      let otpError = null;
      try {
        if (email) {
          const emailResult = await sendOTPEmail(email, candidate.name || email, otp);
          otpSent = emailResult.success;
          if (!otpSent) {
            otpError = emailResult.message || 'Failed to send OTP email';
          }
        } else if (phoneNumber) {
          const smsResult = await sendOTPSMS(phoneNumber, otp);
          otpSent = smsResult.success;
          if (!otpSent) {
            otpError = smsResult.message || 'Failed to send OTP SMS';
            console.error('SMS API Response:', smsResult.data);
          }
        }
      } catch (error) {
        console.error('Error sending OTP:', error);
        otpError = error.message;
        // Continue even if OTP sending fails - OTP is still stored
      }
      
      return {
        isRegistered: false,
        message: otpSent ? 'OTP sent successfully' : `OTP generated but sending failed: ${otpError || 'Unknown error'}`,
        email: candidate.email || email || null,
        phoneNumber: candidate.phone_number || phoneNumber || null,
        otpSent: otpSent,
        ...(otpError && { warning: `OTP is stored but delivery failed: ${otpError}` })
      };
    }
  } else {
    // New candidate - create record with OTP
    const otp = generateOTP();
    const otpExpiresAt = new Date();
    otpExpiresAt.setMinutes(otpExpiresAt.getMinutes() + 10);
    
    const candidateRecord = {
      id: uuidv4(),
      email: email || null,
      phone_number: phoneNumber || null,
      is_registered: false,
      otp: otp,
      otp_expires_at: otpExpiresAt,
      status: 'active',
      vendor_id: null,
      client_id: null,
      created_at: new Date(),
      updated_at: new Date()
    };
    
    await insertOne(candidatesCollection, candidateRecord);
    
    // Send OTP via email or SMS
    let otpSent = false;
    let otpError = null;
    try {
      if (email) {
        const emailResult = await sendOTPEmail(email, email, otp);
        otpSent = emailResult.success;
        if (!otpSent) {
          otpError = emailResult.message || 'Failed to send OTP email';
        }
      } else if (phoneNumber) {
        const smsResult = await sendOTPSMS(phoneNumber, otp);
        otpSent = smsResult.success;
        if (!otpSent) {
          otpError = smsResult.message || 'Failed to send OTP SMS';
          console.error('SMS API Response:', smsResult.data);
        }
      }
    } catch (error) {
      console.error('Error sending OTP:', error);
      otpError = error.message;
      // Continue even if OTP sending fails - OTP is still stored
    }
    
    return {
      isRegistered: false,
      message: otpSent ? 'OTP sent successfully' : `OTP generated but sending failed: ${otpError || 'Unknown error'}`,
      email: email || null,
      phoneNumber: phoneNumber || null,
      otpSent: otpSent,
      ...(otpError && { warning: `OTP is stored but delivery failed: ${otpError}` })
    };
  }
}

/**
 * Step 2: Verify OTP
 * Only for global candidates (superadmin database)
 * Accepts either email OR phoneNumber to find candidate
 */
export async function verifyCandidateOTP(payload) {
  const { email, phoneNumber, otp } = payload;
  
  if (!otp) {
    throw new Error('otp is required');
  }
  
  // Validate that exactly one is provided (not both, not neither)
  if (!email && !phoneNumber) {
    throw new Error('Either email or phoneNumber is required');
  }
  if (email && phoneNumber) {
    throw new Error('Provide either email OR phoneNumber, not both');
  }

  // Only support global candidates in superadmin database
  const candidatesCollection = await getCandidatesCollection('superadmin');
  
  let candidate = null;
  if (email) {
    candidate = await findOne(candidatesCollection, { email });
  } else if (phoneNumber) {
    candidate = await findOne(candidatesCollection, { phone_number: phoneNumber });
  }
  
  if (!candidate) {
    throw new Error('Candidate not found. Please initiate registration first.');
  }
  
  if (candidate.is_registered) {
    throw new Error('Candidate already registered. Please login.');
  }
  
  if (!candidate.otp) {
    throw new Error('No OTP found. Please initiate registration again.');
  }
  
  // Check if OTP expired
  if (candidate.otp_expires_at && new Date(candidate.otp_expires_at) < new Date()) {
    throw new Error('OTP expired. Please request a new OTP.');
  }
  
  // Verify OTP
  if (candidate.otp !== otp) {
    throw new Error('Invalid OTP');
  }
  
  // OTP verified - return success
  return {
    verified: true,
    message: 'OTP verified successfully. Please complete registration.',
    email: candidate.email,
    phoneNumber: candidate.phone_number
  };
}

/**
 * Step 3: Complete registration with details
 * OTP is already verified in previous step, so we just need to check if candidate exists and is not registered
 * Only for global candidates (superadmin database)
 * Can find candidate by email OR phoneNumber (from previous steps)
 * Email is required in payload for login purposes (even if registered with phone only)
 */
export async function completeCandidateRegistration(payload) {
  const { email, phoneNumber, name, collegeName, education, address, password } = payload;
  
  if (!name || !password) {
    throw new Error('name and password are required');
  }
  
  // Email is required for login
  if (!email) {
    throw new Error('email is required for registration (needed for login)');
  }

  // Only support global candidates in superadmin database
  const candidatesCollection = await getCandidatesCollection('superadmin');
  
  // Find candidate by email or phoneNumber (from previous steps)
  let candidate = null;
  if (email) {
    candidate = await findOne(candidatesCollection, { email });
  }
  
  // If not found by email, try phoneNumber (in case they registered with phone only)
  if (!candidate && phoneNumber) {
    candidate = await findOne(candidatesCollection, { phone_number: phoneNumber });
  }
  
  if (!candidate) {
    throw new Error('Candidate not found. Please initiate registration first.');
  }
  
  if (candidate.is_registered) {
    throw new Error('Candidate already registered. Please login.');
  }
  
  // Check if OTP was verified (candidate should exist with email/phone from initiate step)
  if (!candidate.otp) {
    throw new Error('Please complete OTP verification first.');
  }
  
  // Check if OTP expired
  if (candidate.otp_expires_at && new Date(candidate.otp_expires_at) < new Date()) {
    throw new Error('OTP expired. Please request a new OTP.');
  }
  
  // Update candidate with all details
  const updates = {
    name: name,
    email: email, // Set email (required for login)
    phone_number: phoneNumber || candidate.phone_number, // Keep existing phone or update
    college_name: collegeName || null,
    education: education || null,
    address: address || null,
    is_registered: true,
    otp: null, // Clear OTP after successful registration
    otp_expires_at: null,
    updated_at: new Date()
  };
  
  await updateOne(candidatesCollection, { id: candidate.id }, { $set: updates });
  
  // Create login credentials
  const updatedCandidate = { ...candidate, ...updates };
  
  // Create login in superadmin candidatelogin table
  const candidateLoginCollection = await getCandidateLoginCollection();
  await ensureCandidateLogin(candidateLoginCollection, updatedCandidate, password);
  
  return {
    message: 'Registration completed successfully',
    candidate: {
      id: updatedCandidate.id,
      name: updatedCandidate.name,
      email: updatedCandidate.email,
      phoneNumber: updatedCandidate.phone_number,
      collegeName: updatedCandidate.college_name,
      education: updatedCandidate.education,
      address: updatedCandidate.address,
      isRegistered: updatedCandidate.is_registered
    },
    login: {
      username: updatedCandidate.email,
      password: password, // Return the password they set (not default)
      tenantId: 'superadmin',
      loginUrl: '/auth/candidate/login'
    }
  };
}

