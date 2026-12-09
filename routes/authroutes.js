const express = require('express')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')
const {
    registerStudent,
    userLogin,
    registerCoordinator,
    coordinatorLogin,
    login,
    createCoordinator
} = require('../controller/authController')
const { verifySetupToken, setCollegeAdminPassword } = require('../controller/passwordSetupController')

const router = express.Router()

router.post('/login',login)
router.post('/user/register',registerStudent)

router.post('/coordinator/register',registerCoordinator)
router.post('/coordinators', verifytoken, authorizeRoles('collegeAdmin'), createCoordinator)

router.post('/coordinator/login',coordinatorLogin)
router.post('/user/login',userLogin)

router.get('/verify-setup/:token', verifySetupToken)
router.post('/set-password/:token', setCollegeAdminPassword)

module.exports = router