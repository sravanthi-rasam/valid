import { CandidatePayment } from '../models/CandidatePayment.js';
import { AdminPayment } from '../models/AdminPayment.js';
import { ServicePayment } from '../models/ServicePayment.js';
import { getCandidatePaymentsCollection, getServicePaymentsCollection } from '../db/mysql.js';
import { find } from '../db/mysql.js';

/**
 * Get overall payment statistics
 * @param {string} organizationId - Organization ID (default: 'superadmin')
 * @returns {Promise<Object>} Payment statistics
 */
export async function getPaymentStatistics(organizationId = 'superadmin') {
  // Get all candidate payments
  const candidatePayments = await CandidatePayment.findAll({}, organizationId);
  
  // Get all admin payments
  const adminPayments = await AdminPayment.findAll({});
  
  // Get all service payments to calculate service-specific stats
  const servicePaymentsCollection = await getServicePaymentsCollection(organizationId);
  const allServicePayments = await find(servicePaymentsCollection, {});
  
  // Parse service payments
  const parsedServicePayments = allServicePayments.map(sp => {
    const services = Array.isArray(sp.services) ? sp.services : JSON.parse(sp.services || '[]');
    const verifications = Array.isArray(sp.verifications) ? sp.verifications : JSON.parse(sp.verifications || '[]');
    return { ...sp, services, verifications };
  });

  // Calculate overall revenue (all completed payments)
  const completedCandidatePayments = candidatePayments.filter(p => p.payment_status === 'completed');
  const completedAdminPayments = adminPayments.filter(p => p.payment_status === 'completed');
  
  const overallRevenue = {
    amount: 0,
    count: 0,
  };

  completedCandidatePayments.forEach(p => {
    overallRevenue.amount += parseFloat(p.total_amount || 0);
    overallRevenue.count += 1;
  });

  completedAdminPayments.forEach(p => {
    overallRevenue.amount += parseFloat(p.amount || 0);
    overallRevenue.count += 1;
  });

  // Calculate User Services (courses, webinars, podcasts, events)
  const userServices = {
    amount: 0,
    count: 0,
  };

  // Get all services from service_payments
  const allServices = parsedServicePayments.flatMap(sp => sp.services || []);
  
  // Match services with their payments
  allServices.forEach(service => {
    // Find the payment for this service
    const servicePayment = parsedServicePayments.find(sp => 
      sp.services?.some(s => s.serviceId === service.serviceId)
    );
    
    if (servicePayment) {
      const payment = completedCandidatePayments.find(p => p.id === servicePayment.payment_id);
      if (payment && payment.payment_status === 'completed') {
        userServices.amount += parseFloat(service.amount || 0);
        userServices.count += 1;
      }
    }
  });

  // Calculate Verification Payments
  const verificationPayments = {
    amount: 0,
    count: 0,
  };

  const allVerifications = parsedServicePayments.flatMap(sp => sp.verifications || []);
  
  allVerifications.forEach(verification => {
    // Find the payment for this verification
    const servicePayment = parsedServicePayments.find(sp => 
      sp.verifications?.some(v => v.verificationId === verification.verificationId)
    );
    
    if (servicePayment) {
      const payment = completedCandidatePayments.find(p => p.id === servicePayment.payment_id);
      if (payment && payment.payment_status === 'completed') {
        verificationPayments.amount += parseFloat(verification.amount || 0);
        verificationPayments.count += 1;
      }
    }
  });

  // Calculate Admin Credits
  const adminCredits = {
    amount: 0,
    count: 0,
  };

  completedAdminPayments.forEach(p => {
    adminCredits.amount += parseFloat(p.amount || 0);
    adminCredits.count += 1;
  });

  // Calculate service-specific stats
  const courses = {
    amount: 0,
    count: 0,
  };

  const webinars = {
    amount: 0,
    count: 0,
  };

  const podcasts = {
    amount: 0,
    count: 0,
  };

  const events = {
    amount: 0,
    count: 0,
  };

  // Process each service
  allServices.forEach(service => {
    // Find the payment for this service
    const servicePayment = parsedServicePayments.find(sp => 
      sp.services?.some(s => s.serviceId === service.serviceId)
    );
    
    if (servicePayment) {
      const payment = completedCandidatePayments.find(p => p.id === servicePayment.payment_id);
      if (payment && payment.payment_status === 'completed') {
        const amount = parseFloat(service.amount || 0);
        const serviceType = service.serviceType?.toLowerCase();
        
        switch (serviceType) {
          case 'course':
            courses.amount += amount;
            courses.count += 1;
            break;
          case 'webinar':
            webinars.amount += amount;
            webinars.count += 1;
            break;
          case 'podcast':
            podcasts.amount += amount;
            podcasts.count += 1;
            break;
          case 'event':
          case 'seminar':
            events.amount += amount;
            events.count += 1;
            break;
        }
      }
    }
  });

  return {
    overallRevenue: {
      amount: overallRevenue.amount,
      count: overallRevenue.count,
      label: 'Overall Revenue',
    },
    userServices: {
      amount: userServices.amount,
      count: userServices.count,
      label: 'User Services',
      description: 'Candidate courses, webinars, podcasts & events',
    },
    verificationPayments: {
      amount: verificationPayments.amount,
      count: verificationPayments.count,
      label: 'Verification Payments',
      description: 'Candidate verification add-ons',
    },
    adminCredits: {
      amount: adminCredits.amount,
      count: adminCredits.count,
      label: 'Admin Credits',
      description: 'Admin credit purchases and renewals',
    },
    courses: {
      amount: courses.amount,
      count: courses.count,
      label: 'Courses',
      description: 'Total course payments',
    },
    webinars: {
      amount: webinars.amount,
      count: webinars.count,
      label: 'Webinars',
      description: 'Total webinar payments',
    },
    podcasts: {
      amount: podcasts.amount,
      count: podcasts.count,
      label: 'Podcasts',
      description: 'Total podcast payments',
    },
    events: {
      amount: events.amount,
      count: events.count,
      label: 'Events / Seminar',
      description: 'Total event payments',
    },
  };
}

