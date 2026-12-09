const mongoose = require('mongoose');

/**
 * Tracks received Razorpay webhook events with a unique eventId index to prevent duplicate processing.
 */
const webhookEventSchema = new mongoose.Schema({
    eventId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    eventType: {
        type: String,
        required: true,
        trim: true
    },
    status: {
        type: String,
        enum: ['received', 'processing', 'processed', 'ignored', 'failed'],
        default: 'received'
    },
    processingStartedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
