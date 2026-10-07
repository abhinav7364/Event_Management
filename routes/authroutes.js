const express = require('express')
const { registerUser } = require('../controller/authController')
const { userLogin } = require('../controller/authController')
const { registerCoordinator } = require('../controller/authController')

const router = express.Router()

router.post('user/register',registerUser)
router.post('user/login',userLogin)
router.post('/coordinator/register',registerCoordinator)

module.exports = router