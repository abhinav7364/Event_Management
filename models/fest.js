const mongoose = require('mongoose');

/**
 * College fest created by a College Admin; can group multiple events and assigned coordinators.
 */
const festSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        trim: true
    },
    startDate: {
        type: Date,
        required: true
    },
    endDate: {
        type: Date,
        required: true
    },
    venue: {
        type: String,
        trim: true
    },
    banner: {
        type: String,
        trim: true,
        default: ''
    },
    bannerPublicId: {
        type: String,
        default: ''
    },
    college: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'College',
        required: true
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    status: {
        type: String,
        enum: ['draft', 'published'],
        default: 'draft'
    }
}, { timestamps: true });

module.exports = mongoose.model('Fest', festSchema);
