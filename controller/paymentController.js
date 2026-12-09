const mongoose = require('mongoose');
const Payment = require('../models/payment');
const Registration = require('../models/registration');
const Event = require('../models/event');
const User = require('../models/user');
const { getRazorpayClient } = require('../utils/razorpay');

/**
 * Creates (or reuses) a Razorpay order for an unexpired pending paid registration
 * owned by the authenticated student, computing the INR amount in paise from the Event.
 */
const createOrder = async (req, res) => {
    try {
        const { registrationId } = req.body || {};

        if (!registrationId) {
            return res.status(400).json({ message: 'registrationId is required' });
        }

        if (!mongoose.Types.ObjectId.isValid(registrationId)) {
            return res.status(400).json({ message: 'Invalid registration ID' });
        }

        const student = await User.findOne({ _id: req.user.id, role: 'student', isActive: true });
        if (!student) {
            return res.status(403).json({ message: 'Active student account required' });
        }

        const registration = await Registration.findById(registrationId);
        if (!registration) {
            return res.status(404).json({ message: 'Registration not found' });
        }

        if (String(registration.registeredBy) !== String(student._id)) {
            return res.status(403).json({ message: 'Access denied: you do not own this registration' });
        }

        if (registration.status !== 'pending') {
            return res.status(400).json({
                message: `Cannot create payment order for registration with status "${registration.status}"`
            });
        }

        const now = new Date();
        if (registration.holdExpiresAt && new Date(registration.holdExpiresAt) <= now) {
            return res.status(410).json({ message: 'Seat hold has expired' });
        }

        const targetEvent = await Event.findById(registration.event);
        if (!targetEvent) {
            return res.status(404).json({ message: 'Event not found' });
        }

        if (!targetEvent.isPaid || !targetEvent.fee || Number(targetEvent.fee) <= 0) {
            return res.status(400).json({ message: 'Payment is not required for this event' });
        }

        const amountInPaise = Math.round(Number(targetEvent.fee) * 100);
        if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
            return res.status(400).json({ message: 'Invalid event fee configuration' });
        }

        // Reuse an existing valid active order for this registration to prevent duplicates
        const existingPayment = await Payment.findOne({
            registration: registration._id,
            gateway: 'razorpay',
            status: { $in: ['created', 'pending'] }
        });

        if (existingPayment && existingPayment.gatewayOrderId && existingPayment.amount === amountInPaise) {
            return res.status(200).json({
                message: 'Existing payment order retrieved',
                data: {
                    orderId: existingPayment.gatewayOrderId,
                    amount: existingPayment.amount,
                    currency: existingPayment.currency,
                    keyId: process.env.RAZORPAY_KEY_ID,
                    payment: existingPayment
                }
            });
        }

        const razorpay = getRazorpayClient();
        const order = await razorpay.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `reg_${registration._id}`
        });

        const payment = await Payment.create({
            registration: registration._id,
            student: student._id,
            amount: amountInPaise,
            currency: 'INR',
            gateway: 'razorpay',
            gatewayOrderId: order.id,
            status: 'created'
        });

        return res.status(201).json({
            message: 'Payment order created successfully',
            data: {
                orderId: order.id,
                amount: payment.amount,
                currency: payment.currency,
                keyId: process.env.RAZORPAY_KEY_ID,
                payment
            }
        });
    } catch (err) {
        // Handle concurrent order creation race via the partial unique index
        if (err && err.code === 11000 && req.body?.registrationId) {
            const existing = await Payment.findOne({
                registration: req.body.registrationId,
                gateway: 'razorpay',
                status: { $in: ['created', 'pending'] }
            }).catch(() => null);

            if (existing) {
                return res.status(200).json({
                    message: 'Existing payment order retrieved',
                    data: {
                        orderId: existing.gatewayOrderId,
                        amount: existing.amount,
                        currency: existing.currency,
                        keyId: process.env.RAZORPAY_KEY_ID,
                        payment: existing
                    }
                });
            }
        }

        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

module.exports = { createOrder };
