const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { createOrder, verifyPayment } = require('../controller/paymentController');

const router = express.Router();

router.post('/create-order', verifytoken, authorizeRoles('student'), createOrder);
router.post('/verify', verifytoken, authorizeRoles('student'), verifyPayment);

module.exports = router;
