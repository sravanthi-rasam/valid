/**
 * Email Service using ZeptoMail (Zoho)
 * API Endpoint: https://api.zeptomail.com/v1.1/email
 */

const ZEPTOMAIL_API_URL = process.env.ZEPTOMAIL_API_URL || 'https://api.zeptomail.com/v1.1/email';
const ZEPTOMAIL_API_KEY = process.env.ZEPTOMAIL_API_KEY;
const FROM_EMAIL = process.env.ZEPTOMAIL_FROM_EMAIL || 'noreply@validprofile.com';
const FROM_NAME = 'ValidProfile';

/**
 * Send OTP email to candidate
 * @param {string} email - Recipient email address
 * @param {string} name - Recipient name (optional, defaults to email)
 * @param {string} otp - 6-digit OTP code
 * @returns {Promise<Object>} API response
 */
export async function sendOTPEmail(email, name, otp) {
  const emailContent = `
    <p>Dear <strong>${name || email}</strong>,</p>
    <p>Thank you for registering with ValidProfile! Please use the following One-Time Password (OTP) to complete your registration:</p>
    <h2 style="color: #4CAF50; font-size: 32px; text-align: center; margin: 20px 0;">${otp}</h2>
    <p>This OTP is valid for 10 minutes. Please do not share this OTP with anyone.</p>
    <p>If you did not request this OTP, please ignore this email.</p>
    <p><strong>Best regards,</strong><br>ValidProfile Team</p>
  `;

  const payload = {
    from: {
      address: FROM_EMAIL,
      name: FROM_NAME
    },
    to: [
      {
        email_address: {
          address: email,
          name: name || email
        }
      }
    ],
    subject: 'Your One-Time Password (OTP) for Registration - ValidProfile',
    htmlbody: emailContent
  };

  // MOCK MODE: If no API key is provided, log to console and return success
  if (!ZEPTOMAIL_API_KEY) {
    console.log('================================================================');
    console.log('📧 [MOCK EMAIL SERVICE] API Key missing, skipping actual send.');
    console.log(`To: ${name} <${email}>`);
    console.log(`Subject: Your One-Time Password (OTP) for Registration - ValidProfile`);
    console.log(`OTP: ${otp}`);
    console.log('================================================================');

    return {
      success: true,
      message: 'OTP email sent successfully (MOCK)',
      data: { mock: true }
    };
  }

  try {
    const authHeader = ZEPTOMAIL_API_KEY.startsWith('Zoho-enczapikey ') 
      ? ZEPTOMAIL_API_KEY 
      : `Zoho-enczapikey ${ZEPTOMAIL_API_KEY}`;

    const response = await fetch(ZEPTOMAIL_API_URL, {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'authorization': authHeader,
        'cache-control': 'no-cache',
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const responseText = await response.text();
    let responseData;
    
    try {
      responseData = responseText ? JSON.parse(responseText) : {};
    } catch (parseError) {
      console.error('Failed to parse ZeptoMail response as JSON:', responseText);
      throw new Error(`Email API returned invalid JSON (Status: ${response.status}). Response: ${responseText.substring(0, 100)}`);
    }

    if (!response.ok) {
      throw new Error(responseData.message || `Email API error: ${response.status}`);
    }

    return {
      success: true,
      message: 'OTP email sent successfully',
      data: responseData
    };
  } catch (error) {
    console.error('Error sending OTP email:', error);
    throw new Error(`Failed to send OTP email: ${error.message}`);
  }
}

/**
 * Send generic email
 * @param {string} email - Recipient email address
 * @param {string} name - Recipient name
 * @param {string} subject - Email subject
 * @param {string} htmlContent - HTML email content
 * @returns {Promise<Object>} API response
 */
export async function sendEmail(email, name, subject, htmlContent) {
  const payload = {
    from: {
      address: FROM_EMAIL,
      name: FROM_NAME
    },
    to: [
      {
        email_address: {
          address: email,
          name: name || email
        }
      }
    ],
    subject: subject,
    htmlbody: htmlContent
  };

  // MOCK MODE: If no API key is provided, log to console and return success
  if (!ZEPTOMAIL_API_KEY) {
    console.log('================================================================');
    console.log('📧 [MOCK EMAIL SERVICE] API Key missing, skipping actual send.');
    console.log(`To: ${name} <${email}>`);
    console.log(`Subject: ${subject}`);
    console.log('Content Preview:', htmlContent.substring(0, 100) + '...');
    console.log('================================================================');

    return {
      success: true,
      message: 'Email sent successfully (MOCK)',
      data: { mock: true }
    };
  }

  try {
    const authHeader = ZEPTOMAIL_API_KEY.startsWith('Zoho-enczapikey ') 
      ? ZEPTOMAIL_API_KEY 
      : `Zoho-enczapikey ${ZEPTOMAIL_API_KEY}`;

    const response = await fetch(ZEPTOMAIL_API_URL, {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'authorization': authHeader,
        'cache-control': 'no-cache',
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const responseText = await response.text();
    let responseData;
    
    try {
      responseData = responseText ? JSON.parse(responseText) : {};
    } catch (parseError) {
      console.error('Failed to parse ZeptoMail response as JSON:', responseText);
      throw new Error(`Email API returned invalid JSON (Status: ${response.status}). Response: ${responseText.substring(0, 100)}`);
    }

    if (!response.ok) {
      throw new Error(responseData.message || `Email API error: ${response.status}`);
    }

    return {
      success: true,
      message: 'Email sent successfully',
      data: responseData
    };
  } catch (error) {
    console.error('Error sending email:', error);
    throw new Error(`Failed to send email: ${error.message}`);
  }
}

