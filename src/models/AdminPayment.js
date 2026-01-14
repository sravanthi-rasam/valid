import { v4 as uuidv4 } from 'uuid';
import { getAdminPaymentsCollection } from '../db/mysql.js';
import { find, findOne, insertOne, updateOne, deleteOne } from '../db/mysql.js';

/**
 * Admin Payment Model
 * Handles admin payment transactions
 */
export class AdminPayment {
  constructor(data) {
    this.id = data.id || uuidv4();
    this.organization_id = data.organization_id;
    this.payment_id = data.payment_id || `APAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.amount = data.amount || 0;
    this.payment_status = data.payment_status || 'pending';
    this.payment_method = data.payment_method || null;
    this.transaction_id = data.transaction_id || null;
    this.description = data.description || null;
    this.payment_type = data.payment_type || null; // e.g., 'credits', 'subscription', etc.
    this.created_at = data.created_at || new Date();
    this.updated_at = data.updated_at || new Date();
  }

  static async findById(id) {
    const collection = await getAdminPaymentsCollection();
    const record = await findOne(collection, { id });
    return record ? new AdminPayment(record) : null;
  }

  static async findByPaymentId(paymentId) {
    const collection = await getAdminPaymentsCollection();
    const record = await findOne(collection, { payment_id: paymentId });
    return record ? new AdminPayment(record) : null;
  }

  static async findByOrganizationId(organizationId) {
    const collection = await getAdminPaymentsCollection();
    const records = await find(collection, { organization_id: organizationId });
    return records.map(record => new AdminPayment(record));
  }

  static async findAll(filters = {}) {
    const collection = await getAdminPaymentsCollection();
    const records = await find(collection, filters);
    return records.map(record => new AdminPayment(record));
  }

  async save() {
    const collection = await getAdminPaymentsCollection();
    const data = {
      id: this.id,
      organization_id: this.organization_id,
      payment_id: this.payment_id,
      amount: this.amount,
      payment_status: this.payment_status,
      payment_method: this.payment_method,
      transaction_id: this.transaction_id,
      description: this.description,
      payment_type: this.payment_type,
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

  async delete() {
    const collection = await getAdminPaymentsCollection();
    await deleteOne(collection, { id: this.id });
  }

  toJSON() {
    return {
      id: this.id,
      organizationId: this.organization_id,
      paymentId: this.payment_id,
      amount: parseFloat(this.amount),
      paymentStatus: this.payment_status,
      paymentMethod: this.payment_method,
      transactionId: this.transaction_id,
      description: this.description,
      paymentType: this.payment_type,
      createdAt: this.created_at,
      updatedAt: this.updated_at,
    };
  }
}

