const express = require('express')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')
const {
    registerStudent,
    userLogin,
    coordinatorLogin,
    login,
    createCoordinator
} = require('../controller/authController')
const { verifySetupToken, setCollegeAdminPassword } = require('../controller/passwordSetupController')

const router = express.Router()

// Public authentication & student registration
router.post('/login',login)
router.post('/user/register',registerStudent)

// College Admin-only coordinator account creation
router.post('/coordinators', verifytoken, authorizeRoles('collegeAdmin'), createCoordinator)

// Legacy role-specific login endpoints
router.post('/coordinator/login',coordinatorLogin)
router.post('/user/login',userLogin)

// Single-use password setup links for newly approved College Admins
router.get('/verify-setup/:token', verifySetupToken)
router.post('/set-password/:token', setCollegeAdminPassword)

module.exports = router