const BASE_ROLE_TEMPLATE = {
  permissions: {
    Dashboard: { read: true, write: true, delete: false },
    Users: { read: true, write: true, delete: true },
    Jobs: { read: true, write: true, delete: true },
    Candidates: { read: true, write: true, delete: true },
    Roles: { read: true, write: true, delete: true },
    Vendors: { read: true, write: true, delete: true },
    Clients: { read: true, write: true, delete: true },
    Reports: { read: true, write: true, delete: false },
    Settings: { read: true, write: true, delete: false },
    Billing: { read: true, write: true, delete: false },
    Inbox: { read: true, write: true, delete: true }
  },
  dashboardVisibility: {
    dashboardPage: true,
    jobsStatisticsCard: true,
    candidatesStatisticsCard: true,
    usersStatisticsCard: true,
    vendorsStatisticsCard: true,
    clientsStatisticsCard: true,
    reportsSection: true,
    newJobButton: true,
    addCandidateButton: true
  },
  flowFeatures: {
    L1: { enabled: true, canSkip: true },
    L2: { enabled: true, canSkip: true },
    L3: { enabled: true, canSkip: true },
    Screening: { enabled: true, canSkip: true },
    AI_Assessment: { enabled: true, canSkip: true },
    Document_Submission: { enabled: true, canSkip: true },
    Profile_Validation: { enabled: true, canSkip: true },
    Communication_Round: { enabled: true, canSkip: true }
  },
  dataAccess: {
    Dashboard: 'ALL',
    Users: 'ALL',
    Jobs: 'ALL',
    Candidates: 'ALL',
    Roles: 'ALL',
    Vendors: 'ALL',
    Clients: 'ALL',
    Reports: 'ALL',
    Settings: 'ALL',
    Billing: 'ALL',
    Inbox: 'ALL'
  }
};

export function getFullPermissionRoleMeta() {
  return JSON.parse(JSON.stringify(BASE_ROLE_TEMPLATE));
}

