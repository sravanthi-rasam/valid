import swaggerJsdoc from 'swagger-jsdoc';
import { config } from './index.js';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Backend Auth API',
      version: '1.0.0',
      description: 'Multi-tenant Authentication Service API',
      contact: {
        name: 'API Support',
        email: 'support@example.com'
      }
    },
    servers: [
      {
        url: `http://localhost:${config.port}`,
        description: 'Development server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT access token from login. Copy accessToken from /auth/login response.'
        },
        tenantHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'x-tenant-id',
          description: 'Organization/Tenant ID (required only for login endpoint)'
        },
        xsrfToken: {
          type: 'apiKey',
          in: 'header',
          name: 'x-csrf-token',
          description: 'XSRF token for CSRF protection (ONLY required for /auth/refresh endpoint). Get this from XSRF-TOKEN cookie after login.'
        }
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'string'
            },
            errors: {
              type: 'array'
            }
          },
          example: {
            error: 'Error message'
          }
        },
        LoginRequest: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: {
              type: 'string',
              format: 'email',
              example: 'superadmin@exe.in',
              default: 'superadmin@exe.in',
              description: 'User email address'
            },
            password: {
              type: 'string',
              format: 'password',
              example: 'Admin@123',
              default: 'Admin@123',
              description: 'User password'
            }
          },
          example: {
            username: 'superadmin@exe.in',
            password: 'Admin@123'
          }
        },
        LoginResponse: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'Login Successful'
            },
            accessToken: {
              type: 'string',
              example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
            }
          },
          example: {
            message: 'Login Successful',
            accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
          }
        },
        SignupRequest: {
          type: 'object',
          required: ['name', 'email', 'password'],
          properties: {
            name: {
              type: 'string',
              example: 'John Doe'
            },
            email: {
              type: 'string',
              format: 'email',
              example: 'user@example.com'
            },
            password: {
              type: 'string',
              format: 'password',
              minLength: 6,
              example: 'Password123'
            }
          }
        },
        CreateAdminRequest: {
          type: 'object',
          required: ['organizationName', 'email', 'phoneNumber', 'roleId'],
          properties: {
            organizationName: {
              type: 'string',
              maxLength: 8,
              example: 'MyOrg',
              description: 'Organization name (max 8 characters)'
            },
            email: {
              type: 'string',
              format: 'email',
              example: 'admin@myorg.com',
              description: 'Admin email address'
            },
            phoneNumber: {
              type: 'string',
              example: '+1234567890',
              description: 'Admin phone number'
            },
            roleId: {
              type: 'string',
              example: '64ab12cd34ef567890abcd12',
              description: 'Role template ID (from superadmin tenant) to seed the new admin with'
            }
          }
        },
        CreateAdminResponse: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'Organization and admin created successfully'
            },
            id: {
              type: 'string',
              example: '691d60c3ca815acdc27a1874',
              description: 'Organization MongoDB ID'
            },
            organizationName: {
              type: 'string',
              example: 'MyOrg',
              description: 'Organization name'
            },
            email: {
              type: 'string',
              example: 'admin@myorg.com',
              description: 'Admin email address'
            },
            phoneNumber: {
              type: 'string',
              example: '+1234567890',
              description: 'Admin phone number'
            },
            role: {
              type: 'string',
              example: 'ADMIN',
              description: 'Admin role'
            },
            tenantId: {
              type: 'string',
              example: 'a1874',
              description: 'Auto-generated organization ID (last 5 chars of MongoDB ObjectId)'
            },
            username: {
              type: 'string',
              example: 'myor_admin',
              description: 'Auto-generated username'
            }
          }
        },
        UserInfo: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            name: {
              type: 'string'
            },
            email: {
              type: 'string'
            },
            tenantId: {
              type: 'string'
            },
            role: {
              type: 'string'
            },
            permissions: {
              type: 'object'
            }
          }
        },
        RoleRequest: {
          type: 'object',
          required: ['roleName', 'permissions'],
          properties: {
            roleName: {
              type: 'string',
              example: 'Admin',
              description: 'Name of the role'
            },
            status: {
              type: 'string',
              example: 'Active',
              description: 'Role status'
            },
            permissions: {
              type: 'object',
              description: 'Permission map for each module',
              additionalProperties: {
                type: 'object',
                properties: {
                  read: { type: 'boolean' },
                  write: { type: 'boolean' },
                  delete: { type: 'boolean' }
                }
              }
            },
            dashboardVisibility: {
              type: 'object',
              description: 'Dashboard components visibility flags',
              additionalProperties: { type: 'boolean' }
            },
            flowFeatures: {
              type: 'object',
              description: 'Feature flow controls',
              additionalProperties: {
                type: 'object',
                properties: {
                  enabled: { type: 'boolean' },
                  canSkip: { type: 'boolean' }
                }
              }
            },
            dataAccess: {
              type: 'object',
              description: 'Data access scope per module',
              additionalProperties: { type: 'string' }
            }
          }
        },
        RoleResponse: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'Role created successfully'
            },
            roleId: {
              type: 'string',
              example: '665f5ec4f8a8f16c4bb1a123'
            },
            role: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                tenantId: { type: 'string' },
                status: { type: 'string' },
                meta: {
                  type: 'object'
                }
              }
            }
          }
        },
        CreateUserRequest: {
          type: 'object',
          required: ['name', 'email', 'password', 'roleId'],
          properties: {
            name: {
              type: 'string',
              example: 'Admin User'
            },
            email: {
              type: 'string',
              format: 'email',
              example: 'admin@exe.in'
            },
            password: {
              type: 'string',
              format: 'password',
              example: 'Admin@123'
            },
            phoneNumber: {
              type: 'string',
              example: '+1234567890'
            },
            roleId: {
              type: 'string',
              example: '691d79a7d5ddd0f04d73c9ef',
              description: 'Role ID assigned to the user'
            }
          }
        },
        CreateUserResponse: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'User created successfully'
            },
            user: {
              type: 'object',
              properties: {
                id: { type: 'string', example: '665f5ec4f8a8f16c4bb1a555' },
                name: { type: 'string', example: 'Admin User' },
                email: { type: 'string', example: 'admin@exe.in' },
                phoneNumber: { type: 'string', example: '+1234567890' },
                username: { type: 'string', example: 'admin' },
                tenantId: { type: 'string', example: 'superadmin' },
                role: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    status: { type: 'string' }
                  }
                }
              }
            }
          }
        },
        CreateJobRequest: {
          type: 'object',
          required: ['jobId', 'jobTitle', 'location', 'employmentType', 'requiredExperienceMin', 'requiredExperienceMax', 'skillsRequired', 'domain', 'datePosted', 'applicationDeadline', 'status', 'openPositions', 'createdBy'],
          properties: {
            jobId: { type: 'string', example: 'JOB-001' },
            jobTitle: { type: 'string', example: 'Senior Backend Engineer' },
            location: { type: 'string', example: 'Remote' },
            employmentType: { type: 'string', example: 'Full-time' },
            salaryMin: { type: 'number', example: 80000 },
            salaryMax: { type: 'number', example: 120000 },
            requiredExperienceMin: { type: 'number', example: 3 },
            requiredExperienceMax: { type: 'number', example: 6 },
            skillsRequired: {
              type: 'array',
              items: { type: 'string' },
              example: ['Node.js', 'MongoDB', 'AWS']
            },
            optionalSkills: {
              type: 'array',
              items: { type: 'string' },
              example: ['GraphQL', 'Docker']
            },
            domain: { type: 'string', example: 'SaaS' },
            datePosted: { type: 'string', format: 'date-time' },
            applicationDeadline: { type: 'string', format: 'date-time' },
            status: { type: 'string', example: 'Open' },
            openPositions: { type: 'integer', example: 3 },
            priorityLevel: { type: 'string', example: 'High' },
            jobStatusBadge: { type: 'string', example: 'urgent' },
            createdBy: { type: 'string', example: 'superadmin@exe.in' }
          }
        },
        UpdateJobRequest: {
          type: 'object',
          properties: {
            jobTitle: { type: 'string' },
            jobDescription: { 
              type: 'string',
              format: 'binary',
              description: 'PDF or DOC/DOCX file upload for job description'
            },
            location: { type: 'string' },
            employmentType: { type: 'string' },
            salaryMin: { type: 'number' },
            salaryMax: { type: 'number' },
            requiredExperienceMin: { type: 'number' },
            requiredExperienceMax: { type: 'number' },
            skillsRequired: {
              type: 'array',
              items: { type: 'string' }
            },
            optionalSkills: {
              type: 'array',
              items: { type: 'string' }
            },
            domain: { type: 'string' },
            applicationDeadline: { type: 'string', format: 'date-time' },
            status: { type: 'string' },
            openPositions: { type: 'integer' },
            priorityLevel: { type: 'string' },
            jobStatusBadge: { type: 'string' }
          }
        },
        JobResponse: {
          type: 'object',
          properties: {
            id: { type: 'string', example: '665f5ec4f8a8f16c4bb1aabc' },
            jobId: { type: 'string', example: 'JOB-001' },
            jobTitle: { type: 'string' },
            jobDescription: { type: 'string', description: 'File path or text description' },
            location: { type: 'string' },
            employmentType: { type: 'string' },
            salaryMin: { type: 'number' },
            salaryMax: { type: 'number' },
            requiredExperienceMin: { type: 'number' },
            requiredExperienceMax: { type: 'number' },
            skillsRequired: { type: 'array', items: { type: 'string' } },
            optionalSkills: { type: 'array', items: { type: 'string' } },
            domain: { type: 'string' },
            datePosted: { type: 'string', format: 'date-time' },
            applicationDeadline: { type: 'string', format: 'date-time' },
            status: { type: 'string' },
            openPositions: { type: 'integer' },
            priorityLevel: { type: 'string' },
            jobStatusBadge: { type: 'string' },
            createdBy: { type: 'string' },
            tenantId: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' }
          }
        },
        CreateJobResponse: {
          type: 'object',
          properties: {
            message: { type: 'string', example: 'Job created successfully' },
            job: { $ref: '#/components/schemas/JobResponse' }
          }
        },
        JobListResponse: {
          type: 'object',
          properties: {
            jobs: {
              type: 'array',
              items: { $ref: '#/components/schemas/JobResponse' }
            }
          }
        }
      }
    },
    tags: [
      {
        name: 'Authentication',
        description: 'User authentication endpoints'
      },
      {
        name: 'Organization',
        description: 'Organization and admin management'
      },
      {
        name: 'Session',
        description: 'Session management endpoints'
      },
      {
        name: 'Health',
        description: 'Health check endpoints'
      },
      {
        name: 'Roles',
        description: 'Role management endpoints'
      },
      {
        name: 'Users',
        description: 'User management endpoints'
      },
      {
        name: 'Jobs',
        description: 'Job management endpoints'
      },
      {
        name: 'Verifications',
        description: 'Candidate verification management endpoints'
      },
      {
        name: 'Candidates',
        description: 'Candidate registration and management endpoints'
      },
      {
        name: 'Job Candidates',
        description: 'Job candidate management endpoints'
      },
      {
        name: 'Payments',
        description: 'Payment management endpoints'
      },
      {
        name: 'Superadmin',
        description: 'Superadmin only endpoints'
      }
    ],
    // Make bearerAuth required globally for all endpoints (except login/signup)
    security: [
      {
        bearerAuth: []
      }
    ]
  },
  apis: ['./src/routes/*.js', './src/index.js']
};

export const swaggerSpec = swaggerJsdoc(options);

