const express = require('express')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')
const {
    registerStudent,
    userLogin,
    coordinatorLogin,
    refreshAccessToken,
    login,
    createCoordinator,
    getCollegeCoordinators,
    updateCoordinator,
    getMe,
    updateMe,
    logout,
    verifyEmail,
    forgotPassword,
    resetPassword
} = require('../controller/authController')
const { verifySetupToken, setCollegeAdminPassword } = require('../controller/passwordSetupController')

const router = express.Router()

// Public authentication & student registration
router.post('/login', login)
router.post('/refresh', refreshAccessToken)
router.post('/logout', logout)
router.post('/user/register', registerStudent)
router.get('/verify-email/:token', verifyEmail)
router.post('/forgot-password', forgotPassword)
router.post('/reset-password', resetPassword)
router.post('/reset-password/:token', resetPassword)

// Authenticated user profile
router.get('/me', verifytoken, getMe)
router.put('/me', verifytoken, updateMe)

// College Admin-only coordinator account management
router.post('/coordinators', verifytoken, authorizeRoles('collegeAdmin'), createCoordinator)
router.get('/coordinators', verifytoken, authorizeRoles('collegeAdmin'), getCollegeCoordinators)
router.put('/coordinators/:id', verifytoken, authorizeRoles('collegeAdmin'), updateCoordinator)

// Legacy role-specific login endpoints
router.post('/coordinator/login', coordinatorLogin)
router.post('/user/login', userLogin)

// Single-use password setup links for newly approved College Admins
router.get('/verify-setup/:token', verifySetupToken)
router.post('/set-password/:token', setCollegeAdminPassword)

module.exports = router
