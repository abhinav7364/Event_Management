const mongoose = require('mongoose');

/**
 * Student team created for team-based event registrations.
 */
const teamSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'events',
        required: true
    },
    leader: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    intendedSize: {
        type: Number,
        required: true,
        min: 1
    },
    members: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }]
}, { timestamps: true });

// Prevent a student from joining multiple teams for the same event
teamSchema.index({ event: 1, members: 1 }, { unique: true });

module.exports = mongoose.model('Team', teamSchema);
