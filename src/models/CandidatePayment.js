import { v4 as uuidv4 } from 'uuid';
import { getCandidatePaymentsCollection } from '../db/mysql.js';
import { find, findOne, insertOne, updateOne, deleteOne } from '../db/mysql.js';

/**
 * Candidate Payment Model
 * Handles payments for courses, webinars, podcasts, events, and verifications
 */
export class CandidatePayment {
  constructor(data) {
    this.id = data.id || uuidv4();
    this.payment_id = data.payment_id || `CPAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.order_id = data.order_id || null;
    this.total_amount = data.total_amount || 0;
    this.payment_status = data.payment_status || 'pending';
    this.payment_method = data.payment_method || null;
    this.transaction_id = data.transaction_id || null;
    this.payment_type = data.payment_type || null;
    this.description = data.description || null;
    this.created_at = data.created_at || new Date();
    this.updated_at = data.updated_at || new Date();
  }

  static async findById(id, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentsCollection(organizationId);
    const record = await findOne(collection, { id });
    return record ? new CandidatePayment(record) : null;
  }

  static async findByPaymentId(paymentId, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentsCollection(organizationId);
    const record = await findOne(collection, { payment_id: paymentId });
    return record ? new CandidatePayment(record) : null;
  }

  // Note: To find payments by candidate, use CandidatePaymentMapping model

  static async findAll(filters = {}, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentsCollection(organizationId);
    const records = await find(collection, filters);
    return records.map(record => new CandidatePayment(record));
  }

  async save(organizationId = 'superadmin') {
    const collection = await getCandidatePaymentsCollection(organizationId);
    const data = {
      id: this.id,
      payment_id: this.payment_id,
      order_id: this.order_id,
      total_amount: this.total_amount,
      payment_status: this.payment_status,
      payment_method: this.payment_method,
      transaction_id: this.transaction_id,
      payment_type: this.payment_type,
      description: this.description,
      created_at: this.created_at,
      updated_at: new Date(),
    };

    const existing = await findOne(collection, { id: this.id });
    if (existing) {
      await updateOne(collection, { id: this.id }, data);
    } else {
      await insertOne(collection, data);
    }
    return this;
  }

  async delete(organizationId = 'superadmin') {
    const collection = await getCandidatePaymentsCollection(organizationId);
    await deleteOne(collection, { id: this.id });
  }

  toJSON() {
    return {
      id: this.id,
      paymentId: this.payment_id,
      orderId: this.order_id,
      totalAmount: parseFloat(this.total_amount),
      paymentStatus: this.payment_status,
      paymentMethod: this.payment_method,
      transactionId: this.transaction_id,
      paymentType: this.payment_type,
      description: this.description,
      createdAt: this.created_at,
      updatedAt: this.updated_at,
    };
  }
}

