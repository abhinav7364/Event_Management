const mongoose = require('mongoose')

/**
 * Event schema representing college fest or standalone events managed by a coordinator.
 */
const eventSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true
    },
    venue: {
        type: String,
        required: true,
        trim: true
    },
    date: {
        type: Date,
        required: true
    },
    time: {
        type: String,
    },
    description: {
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
    category: {
        type: String,
        trim: true,
        default: 'General'
    },
    registrationOpenDate: {
        type: Date,
        default: null
    },
    registrationCloseDate: {
        type: Date,
        default: null
    },
    participationType: {
        type: String,
        enum: ['individual', 'team', 'both'],
        default: 'individual'
    },
    minTeamSize: {
        type: Number,
        min: 1,
        default: 1
    },
    maxTeamSize: {
        type: Number,
        min: 1,
        default: 1
    },
    maxParticipants: {
        type: Number,
        min: 1,
        default: null
    },
    maxTeams: {
        type: Number,
        min: 1,
        default: null
    },
    reservedParticipants: {
        type: Number,
        min: 0,
        default: 0
    },
    reservedTeams: {
        type: Number,
        min: 0,
        default: 0
    },
    isPaid: {
        type: Boolean,
        default: false
    },
    fee: {
        type: Number,
        min: 0,
        default: 0
    },
    fest: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Fest',
        default: null
    },
    college: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'College'
    },
    coordinator: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    },
    status: {
        type: String,
        enum: ['draft', 'published'],
        default: 'draft'
    }

}, { timestamps: true })

module.exports = mongoose.model("events", eventSchema)