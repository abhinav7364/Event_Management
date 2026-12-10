const mongoose = require('mongoose');

/**
 * Tracks individual and team event registrations while preventing duplicate student participation.
 */
const registrationSchema = new mongoose.Schema({
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'events',
        required: true
    },
    college: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'College',
        required: true
    },
    registrationType: {
        type: String,
        enum: ['individual', 'team'],
        required: true
    },
    registeredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    participants: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }],
    team: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Team',
        default: null
    },
    seatCount: {
        type: Number,
        min: 1,
        default: 1
    },
    status: {
        type: String,
        enum: ['pending', 'confirmed', 'cancelled', 'expired'],
        default: 'confirmed'
    },
    holdExpiresAt: {
        type: Date,
        default: null
    },
    registrationCode: {
        type: String,
        required: true,
        unique: true,
        sparse: true,
        uppercase: true,
        trim: true
    },
    checkedIn: {
        type: Boolean,
        default: false
    },
    checkedInAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

registrationSchema.index(
    { event: 1, participants: 1 },
    {
        unique: true,
        partialFilterExpression: { status: { $in: ['pending', 'confirmed'] } }
    }
);
registrationSchema.index({ event: 1, status: 1, holdExpiresAt: 1 });
registrationSchema.index({ participants: 1 });

module.exports = mongoose.model('Registration', registrationSchema);
