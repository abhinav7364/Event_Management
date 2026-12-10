const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { getRegistrationByCode, checkInByCode } = require('../controller/checkInController');

const router = express.Router();

// Event check-in lookup and check-in by registration code
router.get('/:code', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), getRegistrationByCode);
router.post('/:code', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), checkInByCode);

module.exports = router;
