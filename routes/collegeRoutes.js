const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { getPublicColleges, getPublicCollegeById, updateCollegeProfile } = require('../controller/collegeController');

const router = express.Router();

// Public college profile discovery
router.get('/', getPublicColleges);
router.get('/:id', getPublicCollegeById);

// College Admin profile management
router.put('/:id', verifytoken, authorizeRoles('collegeAdmin'), updateCollegeProfile);

module.exports = router;
