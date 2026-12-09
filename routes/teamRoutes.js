const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const {
    createTeam,
    getTeamById,
    updateTeam,
    removeTeamMember,
    replaceTeamMember
} = require('../controller/teamController');

const router = express.Router();

router.post('/', verifytoken, authorizeRoles('student'), createTeam);
router.get('/:id', verifytoken, authorizeRoles('student', 'coordinator', 'collegeAdmin'), getTeamById);
router.put('/:id', verifytoken, authorizeRoles('student'), updateTeam);
router.delete('/:id/members/:memberId', verifytoken, authorizeRoles('student'), removeTeamMember);
router.put('/:id/members/:memberId', verifytoken, authorizeRoles('student'), replaceTeamMember);

module.exports = router;
