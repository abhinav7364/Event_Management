const mongoose = require('mongoose');

/**
 * Tracks coordinator assignments to fests or events while preserving historical records.
 */
const coordinatorAssignmentSchema = new mongoose.Schema({
    coordinator: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    college: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'College',
        required: true
    },
    assignmentType: {
        type: String,
        enum: ['fest', 'event'],
        required: true
    },
    fest: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Fest',
        default: null
    },
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'events',
        default: null
    },
    assignedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    isActive: {
        type: Boolean,
        default: true
    },
    unassignedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

coordinatorAssignmentSchema.index({ coordinator: 1, fest: 1, isActive: 1 });

module.exports = mongoose.model('CoordinatorAssignment', coordinatorAssignmentSchema);
