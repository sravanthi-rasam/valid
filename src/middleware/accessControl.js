export function forbidCandidateAccess(req, res, next) {
  try {
    const userType = req.user?.userType || req.user?.user_type;
    if (userType === 'CANDIDATE') {
      return res.status(403).json({ error: 'Candidates cannot access this resource' });
    }
    return next();
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Access validation failed' });
  }
}


