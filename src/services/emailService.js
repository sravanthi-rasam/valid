/**
 * Email Service using ZeptoMail (Zoho)
 * API Endpoint: https://api.zeptomail.com/v1.1/email
 */

const ZEPTOMAIL_API_URL = 'https://api.zeptomail.com/v1.1/email';
const ZEPTOMAIL_API_KEY = 'wSsVR61w/Bf1XPt9njesI+1ung5QVAilExx5ilv07CT6GPuX9cdokkzNUAfyGPIdE2dsQTQbp7J6zhkE22AH3Nt7yFoDWSiF9mqRe1U4J3x17qnvhDzOWWpemxqAJYsOwgRonWVmEsgm+g==';
const FROM_EMAIL = 'noreply@validprofile.com';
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

  try {
    const response = await fetch(ZEPTOMAIL_API_URL, {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'authorization': `Zoho-enczapikey ${ZEPTOMAIL_API_KEY}`,
        'cache-control': 'no-cache',
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const responseData = await response.json();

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

  try {
    const response = await fetch(ZEPTOMAIL_API_URL, {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'authorization': `Zoho-enczapikey ${ZEPTOMAIL_API_KEY}`,
        'cache-control': 'no-cache',
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const responseData = await response.json();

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

