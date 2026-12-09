const crypto = require('crypto');
const mongoose = require('mongoose');
const Payment = require('../models/payment');
const WebhookEvent = require('../models/webhookEvent');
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

            const updatedEvent = await Event.findByIdAndUpdate(
                expired.event,
                { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
                { new: true, session }
            );

            if (!updatedEvent) {
                throw new Error(`Associated event ${expired.event} not found while releasing expired hold`);
            }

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
                await Payment.findByIdAndDelete(payment._id).catch(() => { });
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

/**
 * Verifies Razorpay HMAC-SHA256 signature and server-side payment details, then atomically
 * confirms the registration inside a MongoDB transaction (or flags late payments for refund).
 */
const verifyPayment = async (req, res) => {
    try {
        const {
            registrationId,
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature
        } = req.body || {};

        if (
            !registrationId ||
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature ||
            typeof razorpay_order_id !== 'string' ||
            typeof razorpay_payment_id !== 'string' ||
            typeof razorpay_signature !== 'string'
        ) {
            return res.status(400).json({
                message: 'registrationId, razorpay_order_id, razorpay_payment_id, and razorpay_signature are required'
            });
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

        const payment = await Payment.findOne({
            registration: registration._id,
            gatewayOrderId: razorpay_order_id,
            gateway: 'razorpay'
        });

        if (!payment) {
            return res.status(404).json({ message: 'Matching payment order not found for this registration' });
        }

        // Idempotent handling for already-verified payments
        if (payment.status === 'successful') {
            if (payment.gatewayPaymentId === razorpay_payment_id && registration.status === 'confirmed') {
                return res.status(200).json({
                    message: 'Payment already verified',
                    data: { payment, registration }
                });
            }
            return res.status(409).json({
                message: 'Payment has already been processed for this registration'
            });
        }

        if (!['created', 'pending'].includes(payment.status)) {
            return res.status(409).json({
                message: `Cannot verify payment with status "${payment.status}"`
            });
        }

        // Verify HMAC-SHA256 signature using timingSafeEqual
        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keySecret) {
            return res.status(500).json({ message: 'Payment gateway secret is not configured' });
        }

        const expectedSignature = crypto
            .createHmac('sha256', keySecret)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest('hex');

        const expectedBuf = Buffer.from(expectedSignature, 'utf8');
        const providedBuf = Buffer.from(razorpay_signature, 'utf8');
        const signatureValid =
            expectedBuf.length === providedBuf.length &&
            crypto.timingSafeEqual(expectedBuf, providedBuf);

        if (!signatureValid) {
            return res.status(400).json({ message: 'Invalid payment signature' });
        }

        // Server-side verification with Razorpay API
        let rzpPayment;
        try {
            const razorpay = getRazorpayClient();
            rzpPayment = await razorpay.payments.fetch(razorpay_payment_id);
        } catch (gatewayErr) {
            console.error('Razorpay payment fetch failed:', gatewayErr);
            return res.status(502).json({
                message: 'Unable to verify payment with gateway. Please retry shortly.'
            });
        }

        if (
            !rzpPayment ||
            rzpPayment.id !== razorpay_payment_id ||
            rzpPayment.order_id !== payment.gatewayOrderId ||
            Number(rzpPayment.amount) !== payment.amount ||
            String(rzpPayment.currency).toUpperCase() !== payment.currency
        ) {
            return res.status(400).json({
                message: 'Payment details did not match gateway records'
            });
        }

        if (rzpPayment.status === 'authorized') {
            return res.status(409).json({
                message: 'Payment is authorized but not yet captured. Registration cannot be confirmed until payment is captured.'
            });
        }

        if (rzpPayment.status !== 'captured') {
            return res.status(400).json({
                message: `Payment is not captured (gateway status: "${rzpPayment.status}")`
            });
        }

        // Atomic transaction across Payment, Registration, and (if expired) Event
        const session = await mongoose.startSession();
        try {
            session.startTransaction();

            const lockedReg = await Registration.findById(registration._id).session(session);
            const lockedPayment = await Payment.findById(payment._id).session(session);

            if (!lockedReg || !lockedPayment) {
                await session.abortTransaction();
                return res.status(404).json({ message: 'Registration or payment not found' });
            }

            if (lockedPayment.status === 'successful') {
                await session.abortTransaction();
                if (lockedPayment.gatewayPaymentId === razorpay_payment_id && lockedReg.status === 'confirmed') {
                    return res.status(200).json({
                        message: 'Payment already verified',
                        data: { payment: lockedPayment, registration: lockedReg }
                    });
                }
                return res.status(409).json({
                    message: 'Payment has already been processed for this registration'
                });
            }

            const now = new Date();
            const isHoldExpired =
                lockedReg.status !== 'pending' ||
                (lockedReg.holdExpiresAt && new Date(lockedReg.holdExpiresAt) <= now);

            if (isHoldExpired) {
                // Expire pending registration and release capacity if not already expired
                if (lockedReg.status === 'pending') {
                    const expiredReg = await Registration.findOneAndUpdate(
                        { _id: lockedReg._id, status: 'pending' },
                        { status: 'expired', holdExpiresAt: null },
                        { new: true, session }
                    );
                    if (expiredReg) {
                        const seats = expiredReg.seatCount || (Array.isArray(expiredReg.participants) ? expiredReg.participants.length : 1);
                        const teams = expiredReg.registrationType === 'team' ? 1 : 0;
                        const updatedEvent = await Event.findByIdAndUpdate(
                            expiredReg.event,
                            { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
                            { new: true, session }
                        );
                        if (!updatedEvent) {
                            throw new Error(`Associated event ${expiredReg.event} not found while releasing expired hold`);
                        }
                    }
                }

                // Flag payment for refund/reconciliation instead of confirming an expired registration
                const flaggedPayment = await Payment.findOneAndUpdate(
                    { _id: lockedPayment._id, status: { $in: ['created', 'pending'] } },
                    {
                        status: 'successful',
                        gatewayPaymentId: razorpay_payment_id,
                        needsRefund: true,
                        reconciliationNote: 'Payment succeeded after registration hold expired'
                    },
                    { new: true, session }
                );

                await session.commitTransaction();

                return res.status(409).json({
                    message: 'Registration hold has expired. Payment has been recorded and flagged for refund/reconciliation.',
                    data: { payment: flaggedPayment }
                });
            }

            const updatedPayment = await Payment.findOneAndUpdate(
                { _id: lockedPayment._id, status: { $in: ['created', 'pending'] } },
                { status: 'successful', gatewayPaymentId: razorpay_payment_id },
                { new: true, session }
            );

            if (!updatedPayment) {
                await session.abortTransaction();
                return res.status(409).json({ message: 'Payment state changed concurrently' });
            }

            const updatedRegistration = await Registration.findOneAndUpdate(
                { _id: lockedReg._id, status: 'pending' },
                { status: 'confirmed', holdExpiresAt: null },
                { new: true, session }
            );

            if (!updatedRegistration) {
                await session.abortTransaction();
                return res.status(409).json({ message: 'Registration is no longer pending' });
            }

            await session.commitTransaction();

            return res.status(200).json({
                message: 'Payment verified and registration confirmed',
                data: {
                    payment: updatedPayment,
                    registration: updatedRegistration
                }
            });
        } catch (txErr) {
            if (session.inTransaction()) {
                await session.abortTransaction();
            }
            throw txErr;
        } finally {
            await session.endSession();
        }
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

const WEBHOOK_PROCESSING_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Claims a WebhookEvent record for processing using a processingStartedAt lock,
 * allowing retries of failed/unfinished or stale-processing events while blocking concurrent active ones.
 */
const claimWebhookEvent = async (eventId, eventType) => {
    const now = new Date();
    const staleThreshold = new Date(now.getTime() - WEBHOOK_PROCESSING_TIMEOUT_MS);

    try {
        const created = await WebhookEvent.create({
            eventId,
            eventType,
            status: 'processing',
            processingStartedAt: now
        });
        return { webhookEvent: created };
    } catch (err) {
        if (!err || err.code !== 11000) {
            throw err;
        }

        const retried = await WebhookEvent.findOneAndUpdate(
            {
                eventId,
                $or: [
                    { status: { $in: ['failed', 'received'] } },
                    { status: 'processing', processingStartedAt: { $lte: staleThreshold } },
                    { status: 'processing', processingStartedAt: null }
                ]
            },
            { status: 'processing', eventType, processingStartedAt: now },
            { new: true }
        );
        if (retried) {
            return { webhookEvent: retried };
        }

        const existing = await WebhookEvent.findOne({ eventId });
        if (existing && (existing.status === 'processed' || existing.status === 'ignored')) {
            return { duplicateStatus: existing.status };
        }

        return { inProgress: true };
    }
};

/**
 * Processes Razorpay `payment.captured` inside a MongoDB transaction.
 */
const processPaymentCaptured = async (paymentEntity, webhookEventId) => {
    const orderId = paymentEntity?.order_id;
    const rzpPaymentId = paymentEntity?.id;
    const rzpAmount = Number(paymentEntity?.amount);
    const rzpCurrency = String(paymentEntity?.currency || '').toUpperCase();

    if (!orderId || !rzpPaymentId || !Number.isFinite(rzpAmount) || !rzpCurrency || paymentEntity?.status !== 'captured') {
        await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
        return { statusCode: 400, body: { message: 'Invalid payment.captured payload' } };
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const payment = await Payment.findOne({
            gatewayOrderId: orderId,
            gateway: 'razorpay'
        }).session(session);

        if (!payment) {
            await session.abortTransaction();
            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
            return { statusCode: 500, body: { message: 'Matching payment record not found; retry later' } };
        }

        if (payment.amount !== rzpAmount || payment.currency !== rzpCurrency) {
            await session.abortTransaction();
            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
            return { statusCode: 400, body: { message: 'Webhook payment amount or currency mismatch' } };
        }

        const registration = await Registration.findById(payment.registration).session(session);
        if (!registration) {
            await session.abortTransaction();
            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
            return { statusCode: 500, body: { message: 'Associated registration not found' } };
        }

            if (payment.status === 'refunded') {
            const note =
                payment.gatewayPaymentId && payment.gatewayPaymentId !== rzpPaymentId
                    ? `Webhook payment.captured received for already-refunded payment with different gatewayPaymentId (${rzpPaymentId})`
                    : `Webhook payment.captured received after payment was already refunded (${rzpPaymentId})`;

            const updatedRefundedPayment = await Payment.findByIdAndUpdate(
                payment._id,
                {
                    needsRefund: false,
                    reconciliationNote: payment.reconciliationNote || note
                },
                { new: true, session }
            );

            if (!updatedRefundedPayment) {
                await session.abortTransaction();
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
                return { statusCode: 500, body: { message: 'Failed to update refunded payment reconciliation note; retryable' } };
            }

            const updatedWebhook = await WebhookEvent.findByIdAndUpdate(
                webhookEventId,
                { status: 'ignored', processingStartedAt: null },
                { new: true, session }
            );

            if (!updatedWebhook) {
                await session.abortTransaction();
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null }).catch(() => {});
                return { statusCode: 500, body: { message: 'Failed to update webhook event status; retryable' } };
            }

            await session.commitTransaction();

            return {
                statusCode: 200,
                body: {
                    received: true,
                    status: 'ignored',
                    message: 'Payment has already been refunded; registration not confirmed'
                }
            };
        }

        if (payment.status === 'successful') {
                if (payment.gatewayPaymentId === rzpPaymentId) {
                    await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'processed', processingStartedAt: null }, { session });
                    await session.commitTransaction();
                    return { statusCode: 200, body: { received: true, status: 'processed', message: 'Payment already confirmed' } };
                }

                await session.abortTransaction();
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
                return {
                    statusCode: 409,
                    body: { message: 'Payment is already marked successful with a different gatewayPaymentId; investigation required' }
                };
            }

            const now = new Date();
            const isHoldInvalid =
                registration.status !== 'pending' ||
                (registration.holdExpiresAt && new Date(registration.holdExpiresAt) <= now);

            if (isHoldInvalid) {
                if (registration.status === 'pending') {
                    const expiredReg = await Registration.findOneAndUpdate(
                        { _id: registration._id, status: 'pending' },
                        { status: 'expired', holdExpiresAt: null },
                        { new: true, session }
                    );
                    if (expiredReg) {
                        const seats = expiredReg.seatCount || (Array.isArray(expiredReg.participants) ? expiredReg.participants.length : 1);
                        const teams = expiredReg.registrationType === 'team' ? 1 : 0;
                        const updatedEvent = await Event.findByIdAndUpdate(
                            expiredReg.event,
                            { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
                            { new: true, session }
                        );
                        if (!updatedEvent) {
                            throw new Error(`Associated event ${expiredReg.event} not found while releasing expired hold`);
                        }
                    }
                }

                if (payment.status !== 'refunded') {
                const flaggedPayment = await Payment.findOneAndUpdate(
                        { _id: payment._id, status: { $in: ['created', 'pending', 'failed'] } },
                        {
                            status: 'successful',
                            gatewayPaymentId: rzpPaymentId,
                            needsRefund: true,
                            reconciliationNote: 'Webhook payment.captured received after hold expired or registration no longer pending'
                        },
                        { new: true, session }
                    );
                    if (!flaggedPayment) {
                        await session.abortTransaction();
                        await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
                        return { statusCode: 500, body: { message: 'Failed to flag late payment for refund; retryable' } };
                    }
                }

                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'processed', processingStartedAt: null }, { session });
                await session.commitTransaction();
                return { statusCode: 200, body: { received: true, status: 'processed', needsRefund: true } };
            }

        const updatedPayment = await Payment.findOneAndUpdate(
                { _id: payment._id, status: { $in: ['created', 'pending'] } },
                { status: 'successful', gatewayPaymentId: rzpPaymentId },
                { new: true, session }
            );
            if (!updatedPayment) {
                await session.abortTransaction();
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
                return { statusCode: 500, body: { message: 'Failed to update payment state; retryable' } };
            }

        const updatedRegistration = await Registration.findOneAndUpdate(
                { _id: registration._id, status: 'pending' },
                { status: 'confirmed', holdExpiresAt: null },
                { new: true, session }
            );
            if (!updatedRegistration) {
                await session.abortTransaction();
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed', processingStartedAt: null });
                return { statusCode: 500, body: { message: 'Failed to confirm registration; retryable' } };
            }

            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'processed', processingStartedAt: null }, { session });
            await session.commitTransaction();

            return { statusCode: 200, body: { received: true, status: 'processed' } };
        } catch (err) {
            if (session.inTransaction()) {
                await session.abortTransaction();
            }
            throw err;
        } finally {
            await session.endSession();
        }
    };

    /**
     * Processes Razorpay `payment.failed` inside a MongoDB transaction without downgrading successful payments
     * or cancelling pending registrations whose hold is still valid.
     */
    const processPaymentFailed = async (paymentEntity, webhookEventId) => {
        const orderId = paymentEntity?.order_id;
        const rzpPaymentId = paymentEntity?.id;

        if (!orderId) {
            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'failed' });
            return { statusCode: 400, body: { message: 'Invalid payment.failed payload' } };
        }

        const session = await mongoose.startSession();
        try {
            session.startTransaction();

            const payment = await Payment.findOne({
                gatewayOrderId: orderId,
                gateway: 'razorpay'
            }).session(session);

            if (!payment) {
                await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'ignored' }, { session });
                await session.commitTransaction();
                return { statusCode: 200, body: { received: true, status: 'ignored' } };
            }

            // Only mark created/pending payments as failed; never overwrite successful or refunded payments
            await Payment.findOneAndUpdate(
                { _id: payment._id, status: { $in: ['created', 'pending'] } },
                {
                    status: 'failed',
                    ...(rzpPaymentId ? { gatewayPaymentId: rzpPaymentId } : {})
                },
                { new: true, session }
            );

            await WebhookEvent.findByIdAndUpdate(webhookEventId, { status: 'processed' }, { session });
            await session.commitTransaction();

            return { statusCode: 200, body: { received: true, status: 'processed' } };
        } catch (err) {
            if (session.inTransaction()) {
                await session.abortTransaction();
            }
            throw err;
        } finally {
            await session.endSession();
        }
    };

    /**
     * Receives, verifies, and processes Razorpay webhook events idempotently.
     */
    const handleWebhook = async (req, res) => {
        let claimedEventId = null;

        try {
            const signature = req.headers['x-razorpay-signature'];
            if (!signature || typeof signature !== 'string') {
                return res.status(400).json({ message: 'Missing Razorpay webhook signature' });
            }

            const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
            if (!webhookSecret) {
                return res.status(500).json({ message: 'Webhook secret is not configured' });
            }

            if (!Buffer.isBuffer(req.body)) {
                return res.status(400).json({ message: 'Raw request body is required for webhook verification' });
            }

            const expectedSignature = crypto
                .createHmac('sha256', webhookSecret)
                .update(req.body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const providedBuf = Buffer.from(signature, 'utf8');
            const signatureValid =
                expectedBuf.length === providedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, providedBuf);

            if (!signatureValid) {
                return res.status(400).json({ message: 'Invalid webhook signature' });
            }

            let payload;
            try {
                payload = JSON.parse(req.body.toString('utf8'));
            } catch (parseErr) {
                return res.status(400).json({ message: 'Invalid JSON webhook payload' });
            }

            const eventId = req.headers['x-razorpay-event-id'];
            const eventType = payload?.event;

            if (!eventId || typeof eventId !== 'string' || !eventId.trim()) {
                return res.status(400).json({ message: 'x-razorpay-event-id header is required' });
            }

            if (!eventType || typeof eventType !== 'string' || !eventType.trim()) {
                return res.status(400).json({ message: 'Webhook event type is required' });
            }

            const normalizedEventId = eventId.trim();
            const normalizedEventType = eventType.trim();

            const claim = await claimWebhookEvent(normalizedEventId, normalizedEventType);

            if (claim.duplicateStatus) {
                return res.status(200).json({
                    received: true,
                    duplicate: true,
                    status: claim.duplicateStatus,
                    message: 'Webhook event already handled'
                });
            }

            if (claim.inProgress) {
                return res.status(503).json({
                    message: 'Webhook event is currently being processed. Please retry.'
                });
            }

            claimedEventId = claim.webhookEvent._id;
            const paymentEntity = payload?.payload?.payment?.entity;

            let result;
            if (normalizedEventType === 'payment.captured') {
                result = await processPaymentCaptured(paymentEntity, claimedEventId);
            } else if (normalizedEventType === 'payment.failed') {
                result = await processPaymentFailed(paymentEntity, claimedEventId);
            } else {
                await WebhookEvent.findByIdAndUpdate(claimedEventId, { status: 'ignored', processingStartedAt: null });
                result = { statusCode: 200, body: { received: true, status: 'ignored' } };
            }

            return res.status(result.statusCode).json(result.body);
        } catch (err) {
            if (claimedEventId) {
                await WebhookEvent.findByIdAndUpdate(claimedEventId, { status: 'failed', processingStartedAt: null }).catch(() => { });
            }
            console.error('Webhook handling error:', err);
            return res.status(500).json({ message: 'Temporary webhook processing error' });
        }
    };

    module.exports = { createOrder, verifyPayment, handleWebhook };
