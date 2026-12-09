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
    status: {
        type: String,
        enum: ['confirmed', 'cancelled'],
        default: 'confirmed'
    }
}, { timestamps: true });

registrationSchema.index({ event: 1, participants: 1 });
registrationSchema.index({ participants: 1 });

module.exports = mongoose.model('Registration', registrationSchema);
