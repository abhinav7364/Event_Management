const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const {
    createInvitation,
    acceptInvitation,
    revokeInvitation,
    getTeamInvitations
} = require('../controller/invitationController');

const router = express.Router();

// Team invitation management (team leader only)
router.post('/teams/:teamId', verifytoken, authorizeRoles('student'), createInvitation);
router.get('/teams/:teamId', verifytoken, authorizeRoles('student'), getTeamInvitations);
router.patch('/teams/:teamId/:invitationId/revoke', verifytoken, authorizeRoles('student'), revokeInvitation);

// Invitation acceptance (any eligible active student)
router.post('/:token/accept', verifytoken, authorizeRoles('student'), acceptInvitation);

module.exports = router;
