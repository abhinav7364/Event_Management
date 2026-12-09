const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const {
    createRegistration,
    getMyRegistrations,
    getRegistrationById
} = require('../controller/registrationController');

const router = express.Router();

router.post('/', verifytoken, authorizeRoles('student'), createRegistration);
router.get('/my', verifytoken, authorizeRoles('student'), getMyRegistrations);
router.get('/:id', verifytoken, authorizeRoles('student', 'coordinator', 'collegeAdmin'), getRegistrationById);

module.exports = router;
