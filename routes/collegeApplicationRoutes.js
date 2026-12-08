const express = require('express')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')
const {
    collegeRegister,
    getApplications,
    applicationApproved,
    applicationReject
} = require('../controller/collegeApplicationController')

const router = express.Router()

router.post('/college/apply', collegeRegister)
router.get('/admin/college-applications', verifytoken, authorizeRoles('platformAdmin'), getApplications)
router.put('/admin/college-applications/:id/approve', verifytoken, authorizeRoles('platformAdmin'), applicationApproved)
router.put('/admin/college-applications/:id/reject', verifytoken, authorizeRoles('platformAdmin'), applicationReject)

module.exports = router
