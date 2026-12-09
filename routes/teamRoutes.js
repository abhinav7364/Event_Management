const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { createTeam, getTeamById, updateTeam } = require('../controller/teamController');
const {
    createInvitation,
    revokeInvitation,
    getTeamInvitations
} = require('../controller/invitationController');

const router = express.Router();

router.post('/', verifytoken, authorizeRoles('student'), createTeam);
router.get('/:id', verifytoken, authorizeRoles('student', 'coordinator', 'collegeAdmin'), getTeamById);
router.put('/:id', verifytoken, authorizeRoles('student'), updateTeam);

// Team invitation management (team leader only)
router.post('/:teamId/invitations', verifytoken, authorizeRoles('student'), createInvitation);
router.get('/:teamId/invitations', verifytoken, authorizeRoles('student'), getTeamInvitations);
router.patch('/:teamId/invitations/:invitationId/revoke', verifytoken, authorizeRoles('student'), revokeInvitation);

module.exports = router;
