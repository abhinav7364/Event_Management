const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { createTeam, getTeamById, updateTeam } = require('../controller/teamController');

const router = express.Router();

router.post('/', verifytoken, authorizeRoles('student'), createTeam);
router.get('/:id', verifytoken, authorizeRoles('student', 'coordinator', 'collegeAdmin'), getTeamById);
router.put('/:id', verifytoken, authorizeRoles('student'), updateTeam);

module.exports = router;
