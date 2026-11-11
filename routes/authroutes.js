const express = require('express')
const { registerUser } = require('../controller/authController')
const { userLogin } = require('../controller/authController')
const { registerCoordinator } = require('../controller/authController')
const { coordinatorLogin } = require('../controller/authController')
const { login } = require('../controller/authController')

const router = express.Router()

router.post('/login',login)
router.post('/user/register',registerUser)

router.post('/coordinator/register',registerCoordinator)

router.post('/coordinator/login',coordinatorLogin)
router.post('/user/login',userLogin)

module.exports = router