const mongoose = require('mongoose');

/**
 * Payment record linked to a student event registration; amounts are stored in paise.
 */
const paymentSchema = new mongoose.Schema({
    registration: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Registration',
        required: true
    },
    student: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    amount: {
        type: Number,
        required: true,
        min: 1
    },
    currency: {
        type: String,
        required: true,
        default: 'INR',
        uppercase: true,
        trim: true
    },
    gateway: {
        type: String,
        enum: ['razorpay', 'manual'],
        required: true,
        default: 'razorpay'
    },
    gatewayOrderId: {
        type: String,
        trim: true,
        default: null
    },
    gatewayPaymentId: {
        type: String,
        trim: true,
        default: null
    },
    status: {
        type: String,
        enum: ['created', 'pending', 'successful', 'failed', 'refunded'],
        default: 'created'
    },
    needsRefund: {
        type: Boolean,
        default: false
    },
    reconciliationNote: {
        type: String,
        default: null
    }
}, { timestamps: true });

paymentSchema.index({ registration: 1, status: 1 });
paymentSchema.index({ gatewayOrderId: 1 }, { unique: true, sparse: true });
paymentSchema.index(
    { registration: 1 },
    {
        unique: true,
        partialFilterExpression: { status: { $in: ['created', 'pending'] } }
    }
);

module.exports = mongoose.model('Payment', paymentSchema);
