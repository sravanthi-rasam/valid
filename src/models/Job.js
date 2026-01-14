export const JobSchema = {
  _id: null,
  jobId: String,
  jobTitle: String,
  jobDescription: String,
  location: String,
  employmentType: String,
  salaryMin: Number,
  salaryMax: Number,
  requiredExperienceMin: Number,
  requiredExperienceMax: Number,
  skillsRequired: [String],
  optionalSkills: [String],
  domain: String,
  datePosted: Date,
  applicationDeadline: Date,
  status: String,
  openPositions: Number,
  priorityLevel: String,
  jobStatusBadge: String,
  createdBy: String,
  tenantId: String,
  createdAt: Date,
  updatedAt: Date
};

async function safeCreateIndex(collection, keys, options = {}) {
  const name =
    options.name ||
    Object.entries(keys)
      .map(([field, direction]) => `${field}_${direction}`)
      .join('_');

  try {
    const exists = await collection.indexExists(name);
    if (!exists) {
      await collection.createIndex(keys, { ...options, name });
    }
  } catch (error) {
    if (error.code === 26) {
      await collection.db.createCollection(collection.collectionName);
      await collection.createIndex(keys, { ...options, name });
      return;
    }
    if (error.code === 85 || error.code === 86) {
      return;
    }
    throw error;
  }
}

export async function createJobIndexes(collection) {
  await safeCreateIndex(collection, { tenantId: 1 }, { name: 'tenantId_1' });
  await safeCreateIndex(collection, { jobId: 1, tenantId: 1 }, { unique: true, name: 'jobId_tenantId_1' });
  await safeCreateIndex(collection, { status: 1 }, { name: 'status_1' });
  await safeCreateIndex(collection, { domain: 1 }, { name: 'domain_1' });
  await safeCreateIndex(collection, { datePosted: 1 }, { name: 'datePosted_1' });
}

