const express = require('express')
const collegeApplication = require('../models/collegeApplication')

const router = express.Router()

router.get('/college-application', collegeApplication)

module.exports = router