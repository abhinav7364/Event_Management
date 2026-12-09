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

const isDefiniteNoOrderCreated = (err) => {
    const status = err && (err.statusCode || err.status);
    if (typeof status === 'number' && status >= 400 && status < 500) {
        return true;
    }
    return Boolean(err && err.code === 'RAZORPAY_CONFIG_MISSING');
};

/**
 * Attempts to reconcile a Payment record that has gatewayOrderId: null by checking Razorpay
 * for an existing order whose notes.paymentId exactly matches existingPayment._id.
 */
const reconcileUnlinkedPayment = async (existingPayment, registrationId, amountInPaise) => {
    const receipt = `reg_${registrationId}`;

    let items = [];
    try {
        const razorpay = getRazorpayClient();
        const response = await razorpay.orders.all({ receipt });
        items = Array.isArray(response?.items) ? response.items : [];
    } catch (gatewayErr) {
        console.error('Razorpay reconciliation lookup failed:', gatewayErr);
        return { unavailable: true };
    }

    const matchedOrder = items.find((o) =>
        o.receipt === receipt &&
        o.amount === amountInPaise &&
        o.currency === 'INR' &&
        Boolean(o.notes && o.notes.paymentId && String(o.notes.paymentId) === String(existingPayment._id))
    );

    if (matchedOrder) {
        const reconciled = await Payment.findOneAndUpdate(
            { _id: existingPayment._id, status: 'created', gatewayOrderId: null },
            { gatewayOrderId: matchedOrder.id },
            { new: true }
        );
        if (!reconciled) {
            return { notActive: true };
        }
        return { reconciled };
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
            if (!existingPayment.gatewayOrderId) {
                if (existingPayment.status !== 'created') {
                    return res.status(409).json({
                        message: 'An active payment is already in progress for this registration.'
                    });
                }

                const { reconciled, unavailable } = await reconcileUnlinkedPayment(
                    existingPayment,
                    registration._id,
                    amountInPaise
                );

                if (reconciled && reconciled.amount === amountInPaise) {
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

                if (unavailable) {
                    return res.status(503).json({
                        message: 'Unable to verify in-progress payment order with gateway. Please retry shortly.'
                    });
                }

                return res.status(409).json({
                    message: 'A payment order is already in progress or awaiting reconciliation for this registration.'
                });
            }

            if (existingPayment.amount !== amountInPaise) {
                if (existingPayment.status === 'pending') {
                    return res.status(409).json({
                        message: 'An active payment with a different amount already exists for this registration'
                    });
                }

                await Payment.findOneAndUpdate(
                    { _id: existingPayment._id, status: 'created', gatewayOrderId: existingPayment.gatewayOrderId },
                    { status: 'failed' }
                );
            } else {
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
            if (isDefiniteNoOrderCreated(gatewayErr)) {
                // Definite 4xx/config rejection: Razorpay did not create an order, so release the slot
                await Payment.findByIdAndDelete(payment._id).catch(() => {});
                console.error('Razorpay rejected order creation:', gatewayErr);
                return res.status(502).json({
                    message: 'Payment gateway rejected order creation. Please try again.'
                });
            }

            // Network timeout / 5xx / unknown error: preserve placeholder so retry can reconcile
            console.error('Uncertain Razorpay order creation outcome; preserving placeholder:', {
                paymentId: payment._id,
                registrationId: registration._id,
                error: gatewayErr?.message || gatewayErr
            });
            return res.status(502).json({
                message: 'Payment gateway response was uncertain. Please retry shortly.'
            });
        }

        let updatedPayment;
        try {
            updatedPayment = await Payment.findOneAndUpdate(
                { _id: payment._id, status: 'created', gatewayOrderId: null },
                { gatewayOrderId: order.id },
                { new: true }
            );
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

        if (!updatedPayment) {
            return res.status(409).json({
                message: 'Payment record is no longer active'
            });
        }

        return res.status(201).json({
            message: 'Payment order created successfully',
            data: {
                orderId: order.id,
                amount: updatedPayment.amount,
                currency: updatedPayment.currency,
                keyId: process.env.RAZORPAY_KEY_ID,
                payment: updatedPayment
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
