import Razorpay from 'razorpay';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { getDB, insertOne, updateOne } from '../db/mysql.js';

// Initialize Razorpay
const getRazorpay = () => {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
        throw new Error('Razorpay credentials missing in .env');
    }
    return new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET
    });
};

/**
 * Create a new Razorpay order
 */
export async function createPaymentOrder(organizationId, orderData) {
    try {
        const db = await getDB(organizationId);
        const paymentId = uuidv4();
        const razorpayInstance = getRazorpay();

        // 1. Create order in Razorpay
        const options = {
            amount: Math.round(orderData.amount * 100), // Amount in paise
            currency: 'INR',
            receipt: `rcpt_${paymentId.substring(0, 8)}` // Shorten to avoid 40 char limit
        };

        const order = await razorpayInstance.orders.create(options);

        // 2. Save order in database
        const paymentRecord = {
            id: paymentId,
            user_id: orderData.user_id,
            course_id: orderData.course_id,
            amount: orderData.amount,
            razorpay_order_id: order.id,
            status: 'pending'
        };

        await insertOne({ pool: db, table: 'payments' }, paymentRecord);

        return {
            success: true,
            data: {
                payment_id: paymentId,
                razorpay_order_id: order.id,
                amount: orderData.amount,
                currency: 'INR'
            }
        };
    } catch (error) {
        console.error('Full Razorpay Error:', JSON.stringify(error, null, 2));
        const msg = error.error?.description || error.description || error.message || 'Razorpay order creation failed';
        const err = new Error(msg);
        err.description = msg;
        throw err;
    }
}

/**
 * Verify Razorpay payment signature
 */
export async function verifyPaymentSignature(organizationId, verifyData) {
    const db = await getDB(organizationId);

    // Support both snake_case and camelCase for flexibility
    const razorpay_order_id = verifyData.razorpay_order_id || verifyData.razorpayOrderId;
    const razorpay_payment_id = verifyData.razorpay_payment_id || verifyData.razorpayPaymentId;
    const razorpay_signature = verifyData.razorpay_signature || verifyData.razorpaySignature;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        throw new Error('Missing required Razorpay verification fields (order_id, payment_id, or signature)');
    }

    // 1. Verify signature
    const secret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    const text = `${razorpay_order_id}|${razorpay_payment_id}`;
    const generatedSignature = crypto
        .createHmac('sha256', secret)
        .update(text)
        .digest('hex');

    console.log('Signature Verification Debug:', {
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        generated: generatedSignature,
        received: razorpay_signature,
        match: generatedSignature === razorpay_signature
    });

    if (generatedSignature !== razorpay_signature) {
        const error = new Error('Invalid payment signature');
        if (process.env.NODE_ENV === 'development') {
            error.details = {
                orderId: razorpay_order_id,
                paymentId: razorpay_payment_id,
                generated: generatedSignature,
                received: razorpay_signature
            };
        }
        throw error;
    }

    // 2. Update payment status in database
    await db.execute(
        `UPDATE payments SET status = 'paid', razorpay_payment_id = ?, razorpay_signature = ? WHERE razorpay_order_id = ?`,
        [razorpay_payment_id, razorpay_signature, razorpay_order_id]
    );

    return {
        success: true,
        message: 'Payment verified successfully'
    };
}
