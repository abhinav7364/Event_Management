const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { createOrder } = require('../controller/paymentController');

const router = express.Router();

router.post('/create-order', verifytoken, authorizeRoles('student'), createOrder);

module.exports = router;
