const express = require('express')
const collegeApplication = require('../models/collegeApplication')
const { applicationApproved, applicationReject } = require('../controller/collegeApplicationController')

const router = express.Router()

router.get('/college-application', collegeApplication)
router.put('/college-application/:id/approve', applicationApproved)
router.put('/college-application/:id/reject', applicationReject)


module.exports = router