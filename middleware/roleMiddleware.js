/**
 * Route-level RBAC middleware factory. Must run after verifytoken so req.user.role is populated.
 */
const authorizeRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user || !req.user.role) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                message: 'Access denied: insufficient permissions'
            });
        }

        next();
    };
};

module.exports = authorizeRoles;