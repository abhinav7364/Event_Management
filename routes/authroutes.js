const express = require('express')
const { registerStudent } = require('../controller/authController')
const { userLogin } = require('../controller/authController')
const { registerCoordinator } = require('../controller/authController')
const { coordinatorLogin } = require('../controller/authController')
const { login } = require('../controller/authController')
const { verifySetupToken, setCollegeAdminPassword } = require('../controller/passwordSetupController')

const router = express.Router()

router.post('/login',login)
router.post('/user/register',registerStudent)

router.post('/coordinator/register',registerCoordinator)

router.post('/coordinator/login',coordinatorLogin)
router.post('/user/login',userLogin)

router.get('/verify-setup/:token', verifySetupToken)
router.post('/set-password/:token', setCollegeAdminPassword)

module.exports = router