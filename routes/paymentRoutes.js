const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const { createOrder, verifyPayment, handleWebhook } = require('../controller/paymentController');

const router = express.Router();

// Public webhook endpoint called directly by Razorpay (verified via x-razorpay-signature)
router.post('/webhook', handleWebhook);

router.post('/create-order', verifytoken, authorizeRoles('student'), createOrder);
router.post('/verify', verifytoken, authorizeRoles('student'), verifyPayment);

module.exports = router;
