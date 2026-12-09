const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { acceptInvitation } = require('../controller/invitationController');

const router = express.Router();

router.post('/:token/accept', verifytoken, authorizeRoles('student'), acceptInvitation);

module.exports = router;
