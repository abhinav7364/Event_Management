const express = require('express');
const { getPublicColleges, getPublicCollegeById } = require('../controller/collegeController');

const router = express.Router();

// Public college profile discovery
router.get('/', getPublicColleges);
router.get('/:id', getPublicCollegeById);

module.exports = router;
