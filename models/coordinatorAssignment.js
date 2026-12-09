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
        default: null,
        required: function () {
            return this.assignmentType === 'fest';
        }
    },
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'events',
        default: null,
        required: function () {
            return this.assignmentType === 'event';
        }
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

// Prevent duplicate active assignments while allowing historical inactive records
coordinatorAssignmentSchema.index(
    { coordinator: 1, fest: 1 },
    {
        unique: true,
        partialFilterExpression: { assignmentType: 'fest', isActive: true }
    }
);

coordinatorAssignmentSchema.index(
    { coordinator: 1, event: 1 },
    {
        unique: true,
        partialFilterExpression: { assignmentType: 'event', isActive: true }
    }
);

module.exports = mongoose.model('CoordinatorAssignment', coordinatorAssignmentSchema);
