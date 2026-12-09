const mongoose = require('mongoose');
const Payment = require('../models/payment');
const Registration = require('../models/registration');
const Event = require('../models/event');
const User = require('../models/user');
const { getRazorpayClient } = require('../utils/razorpay');

/**
 * Validates that a paid event fee is finite, > 0, and has at most 2 decimal places,
 * returning the exact integer amount in paise without floating-point rounding.
 */
const parseFeeToPaise = (rawFee) => {
    const feeNumber = Number(rawFee);
    if (!Number.isFinite(feeNumber) || feeNumber <= 0) {
        return { error: 'Event fee must be a finite number greater than zero' };
    }

    const feeStr = feeNumber.toString();
    if (!/^\d+(\.\d{1,2})?$/.test(feeStr)) {
        return { error: 'Event fee must have at most two decimal places' };
    }

    const [rupees, paise = ''] = feeStr.split('.');
    const amountInPaise = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
    return { amountInPaise };
};

/**
 * Atomically expires an elapsed pending registration hold and releases its reserved Event capacity
 * inside a MongoDB transaction so concurrent requests cannot release capacity twice.
 */
const expireRegistrationHold = async (registrationId, now) => {
    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const expired = await Registration.findOneAndUpdate(
            { _id: registrationId, status: 'pending', holdExpiresAt: { $lte: now } },
            { status: 'expired', holdExpiresAt: null },
            { new: true, session }
        );

        if (expired) {
            const seats = expired.seatCount || (Array.isArray(expired.participants) ? expired.participants.length : 1);
            const teams = expired.registrationType === 'team' ? 1 : 0;

            await Event.findByIdAndUpdate(
                expired.event,
                { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
                { session }
            );

            await Payment.updateMany(
                { registration: expired._id, status: { $in: ['created', 'pending'] } },
                { status: 'failed' },
                { session }
            );
        }

        await session.commitTransaction();
    } catch (err) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        throw err;
    } finally {
        await session.endSession();
    }
};

const STALE_PLACEHOLDER_MS = 30 * 1000;

/**
 * Attempts to reconcile a Payment record that has gatewayOrderId: null by checking Razorpay
 * for an existing order matching the registration receipt and amount.
 */
const reconcileUnlinkedPayment = async (existingPayment, registrationId, amountInPaise) => {
    const receipt = `reg_${registrationId}`;
    const razorpay = getRazorpayClient();
    const response = await razorpay.orders.all({ receipt });
    const items = Array.isArray(response?.items) ? response.items : [];

    const matchedOrder = items.find((o) =>
        o.receipt === receipt &&
        o.amount === amountInPaise &&
        o.currency === 'INR' &&
        (!o.notes?.paymentId || String(o.notes.paymentId) === String(existingPayment._id))
    );

    if (matchedOrder) {
        const reconciled = await Payment.findOneAndUpdate(
            { _id: existingPayment._id, status: 'created', gatewayOrderId: null },
            { gatewayOrderId: matchedOrder.id },
            { new: true }
        );
        return { reconciled: reconciled || { ...existingPayment, gatewayOrderId: matchedOrder.id } };
    }

    const createdAtMs = existingPayment.createdAt ? new Date(existingPayment.createdAt).getTime() : 0;
    if (Date.now() - createdAtMs >= STALE_PLACEHOLDER_MS) {
        await Payment.findOneAndUpdate(
            { _id: existingPayment._id, status: 'created', gatewayOrderId: null },
            { status: 'failed' }
        );
        return { clearedStale: true };
    }

    return { inProgress: true };
};

/**
 * Creates (or reuses/reconciles) a Razorpay order for an unexpired pending paid registration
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
            await expireRegistrationHold(registration._id, now);
            return res.status(410).json({ message: 'Seat hold has expired' });
        }

        const targetEvent = await Event.findById(registration.event);
        if (!targetEvent) {
            return res.status(404).json({ message: 'Event not found' });
        }

        if (!targetEvent.isPaid) {
            return res.status(400).json({ message: 'Payment is not required for this event' });
        }

        const { amountInPaise, error: feeError } = parseFeeToPaise(targetEvent.fee);
        if (feeError) {
            return res.status(400).json({ message: feeError });
        }

        const existingPayment = await Payment.findOne({
            registration: registration._id,
            status: { $in: ['created', 'pending'] }
        });

        if (existingPayment) {
            if (existingPayment.amount !== amountInPaise) {
                if (existingPayment.status === 'pending') {
                    return res.status(409).json({
                        message: 'An active payment with a different amount already exists for this registration'
                    });
                }

                await Payment.findOneAndUpdate(
                    { _id: existingPayment._id, status: 'created' },
                    { status: 'failed' }
                );
            } else if (existingPayment.gatewayOrderId) {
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
            } else {
                const { reconciled, clearedStale } = await reconcileUnlinkedPayment(
                    existingPayment,
                    registration._id,
                    amountInPaise
                );

                if (reconciled) {
                    return res.status(200).json({
                        message: 'Existing payment order reconciled and retrieved',
                        data: {
                            orderId: reconciled.gatewayOrderId,
                            amount: reconciled.amount,
                            currency: reconciled.currency,
                            keyId: process.env.RAZORPAY_KEY_ID,
                            payment: reconciled
                        }
                    });
                }

                if (!clearedStale) {
                    return res.status(409).json({
                        message: 'A payment order is already in progress for this registration. Please retry shortly.'
                    });
                }
            }
        }

        // Claim the single active payment slot via the partial unique index before calling Razorpay
        const payment = await Payment.create({
            registration: registration._id,
            student: student._id,
            amount: amountInPaise,
            currency: 'INR',
            gateway: 'razorpay',
            gatewayOrderId: null,
            status: 'created'
        });

        let order;
        try {
            const razorpay = getRazorpayClient();
            order = await razorpay.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: `reg_${registration._id}`,
                notes: {
                    registrationId: String(registration._id),
                    paymentId: String(payment._id)
                }
            });
        } catch (gatewayErr) {
            // Gateway call failed before any Razorpay order was created; release the placeholder slot
            await Payment.findByIdAndDelete(payment._id).catch(() => {});
            console.error('Razorpay order creation failed:', gatewayErr);
            return res.status(502).json({
                message: 'Payment gateway error. Please try again.'
            });
        }

        try {
            payment.gatewayOrderId = order.id;
            await payment.save();
        } catch (dbErr) {
            // Preserve the Payment record so retries cannot create a duplicate Razorpay order
            console.error('Failed to persist gatewayOrderId; reconciliation required:', {
                paymentId: payment._id,
                registrationId: registration._id,
                gatewayOrderId: order.id,
                amount: amountInPaise,
                error: dbErr.message
            });
            return res.status(500).json({
                message: 'Payment order created with gateway but failed to save locally. Please retry shortly or contact support.'
            });
        }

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
        if (err && err.code === 11000 && req.body?.registrationId) {
            const existing = await Payment.findOne({
                registration: req.body.registrationId,
                status: { $in: ['created', 'pending'] }
            }).catch(() => null);

            if (existing && existing.gatewayOrderId) {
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

            return res.status(409).json({
                message: 'A payment order is already in progress or awaiting reconciliation for this registration.'
            });
        }

        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

module.exports = { createOrder };
