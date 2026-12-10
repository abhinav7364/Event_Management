const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const {
    createRegistration,
    confirmRegistration,
    cancelRegistration,
    getMyRegistrations,
    getRegistrationById,
    getRegistrationByCode,
    checkInByCode
} = require('../controller/registrationController');

const router = express.Router();

router.post('/', verifytoken, authorizeRoles('student'), createRegistration);
router.get('/my', verifytoken, authorizeRoles('student'), getMyRegistrations);

// Event check-in lookup and check-in by registration code (before /:id)
router.get('/code/:code', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), getRegistrationByCode);
router.post('/code/:code/check-in', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), checkInByCode);

router.post('/:id/confirm', verifytoken, authorizeRoles('student'), confirmRegistration);
router.patch('/:id/cancel', verifytoken, authorizeRoles('student'), cancelRegistration);
router.get('/:id', verifytoken, authorizeRoles('student', 'coordinator', 'collegeAdmin'), getRegistrationById);

module.exports = router;
