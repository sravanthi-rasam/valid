import { v4 as uuidv4 } from 'uuid';
import { getCandidatePaymentMappingsCollection } from '../db/mysql.js';
import { find, findOne, insertOne, deleteOne } from '../db/mysql.js';

/**
 * Candidate Payment Mapping Model
 * Maps payments to candidates (many-to-many relationship)
 */
export class CandidatePaymentMapping {
  constructor(data) {
    this.id = data.id || uuidv4();
    this.payment_id = data.payment_id;
    this.candidate_id = data.candidate_id;
    this.created_at = data.created_at || new Date();
  }

  static async findById(id, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    const record = await findOne(collection, { id });
    return record ? new CandidatePaymentMapping(record) : null;
  }

  static async findByPaymentId(paymentId, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    const records = await find(collection, { payment_id: paymentId });
    return records.map(record => new CandidatePaymentMapping(record));
  }

  static async findByCandidateId(candidateId, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    const records = await find(collection, { candidate_id: candidateId });
    return records.map(record => new CandidatePaymentMapping(record));
  }

  static async findAll(filters = {}, organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    const records = await find(collection, filters);
    return records.map(record => new CandidatePaymentMapping(record));
  }

  async save(organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    const data = {
      id: this.id,
      payment_id: this.payment_id,
      candidate_id: this.candidate_id,
      created_at: this.created_at,
    };

    await insertOne(collection, data);
    return this;
  }

  async delete(organizationId = 'superadmin') {
    const collection = await getCandidatePaymentMappingsCollection(organizationId);
    await deleteOne(collection, { id: this.id });
  }

  toJSON() {
    return {
      id: this.id,
      paymentId: this.payment_id,
      candidateId: this.candidate_id,
      createdAt: this.created_at,
    };
  }
}

