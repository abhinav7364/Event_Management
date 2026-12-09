const mongoose = require('mongoose');

/**
 * Single-use, 48-hour team invitation storing only the SHA-256 hash of the token.
 */
const invitationSchema = new mongoose.Schema({
    team: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Team',
        required: true
    },
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'events',
        required: true
    },
    invitedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    invitedStudent: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    tokenHash: {
        type: String,
        required: true,
        unique: true,
        select: false
    },
    status: {
        type: String,
        enum: ['pending', 'accepted', 'revoked', 'expired'],
        default: 'pending'
    },
    expiresAt: {
        type: Date,
        required: true
    },
    acceptedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    acceptedAt: {
        type: Date,
        default: null
    },
    revokedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

invitationSchema.index({ team: 1, status: 1 });
invitationSchema.index(
    { team: 1, invitedStudent: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: 'pending',
            invitedStudent: { $type: 'objectId' }
        }
    }
);

module.exports = mongoose.model('Invitation', invitationSchema);
