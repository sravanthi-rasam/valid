import { v4 as uuidv4 } from 'uuid';
import { getServicePaymentsCollection } from '../db/mysql.js';
import { find, findOne, insertOne, updateOne, deleteOne } from '../db/mysql.js';

/**
 * Service Payment Model
 * Stores all service payments (courses, podcasts, events, webinars) with JSON arrays
 * Each record can contain multiple services in JSON format
 */
export class ServicePayment {
  constructor(data) {
    this.id = data.id || uuidv4();
    this.payment_id = data.payment_id;
    this.candidate_id = data.candidate_id;
    
    // Parse JSON fields if they come as strings from database
    // services: Array of { serviceId, serviceType, serviceName, amount, purchaseDate }
    this.services = Array.isArray(data.services) 
      ? data.services 
      : (data.services ? JSON.parse(data.services) : []);
    
    // verifications: Array of { verificationId, verificationType, amount, purchaseDate }
    this.verifications = Array.isArray(data.verifications) 
      ? data.verifications 
      : (data.verifications ? JSON.parse(data.verifications) : []);
    
    this.created_at = data.created_at || new Date();
    this.updated_at = data.updated_at || new Date();
  }

  static async findById(id, organizationId = 'superadmin') {
    const collection = await getServicePaymentsCollection(organizationId);
    const record = await findOne(collection, { id });
    return record ? new ServicePayment(record) : null;
  }

  static async findByPaymentId(paymentId, organizationId = 'superadmin') {
    const collection = await getServicePaymentsCollection(organizationId);
    const records = await find(collection, { payment_id: paymentId });
    return records.map(record => new ServicePayment(record));
  }

  static async findByCandidateId(candidateId, organizationId = 'superadmin') {
    const collection = await getServicePaymentsCollection(organizationId);
    const records = await find(collection, { candidate_id: candidateId });
    return records.map(record => new ServicePayment(record));
  }

  static async findAll(filters = {}, organizationId = 'superadmin') {
    const collection = await getServicePaymentsCollection(organizationId);
    const records = await find(collection, filters);
    return records.map(record => new ServicePayment(record));
  }

  async save(organizationId = 'superadmin') {
    const collection = await getServicePaymentsCollection(organizationId);
    const data = {
      id: this.id,
      payment_id: this.payment_id,
      candidate_id: this.candidate_id,
      services: JSON.stringify(this.services),
      verifications: JSON.stringify(this.verifications),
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
    const collection = await getServicePaymentsCollection(organizationId);
    await deleteOne(collection, { id: this.id });
  }

  // Add new service to the services array
  addService(serviceId, serviceType, serviceName, amount, purchaseDate = new Date()) {
    const service = {
      serviceId,
      serviceType, // 'course', 'webinar', 'podcast', 'event'
      serviceName,
      amount: parseFloat(amount),
      purchaseDate: purchaseDate instanceof Date ? purchaseDate.toISOString() : purchaseDate,
    };
    
    // Check if service already exists
    const exists = this.services.some(s => s.serviceId === serviceId);
    if (!exists) {
      this.services.push(service);
      this.updated_at = new Date();
    }
  }

  // Add new verification to the verifications array
  addVerification(verificationId, verificationType, amount, purchaseDate = new Date()) {
    const verification = {
      verificationId,
      verificationType,
      amount: parseFloat(amount),
      purchaseDate: purchaseDate instanceof Date ? purchaseDate.toISOString() : purchaseDate,
    };
    
    // Check if verification already exists
    const exists = this.verifications.some(v => v.verificationId === verificationId);
    if (!exists) {
      this.verifications.push(verification);
      this.updated_at = new Date();
    }
  }

  toJSON() {
    return {
      id: this.id,
      paymentId: this.payment_id,
      candidateId: this.candidate_id,
      services: this.services,
      verifications: this.verifications,
      createdAt: this.created_at,
      updatedAt: this.updated_at,
    };
  }
}

