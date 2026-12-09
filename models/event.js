const mongoose = require('mongoose')

/**
 * Event schema representing college fest or standalone events managed by a coordinator.
 */
const eventSchema = new mongoose.Schema({
    title:{
        type:String,
        required:true,
        trim:true
    },
    venue:{
        type:String,
        required:true,
        trim:true
    },
    date:{
        type:String,
        required:true
    },
    time:{
        type:String,
    },
    description:{
        type:String,
        trim:true
    },
    fest:{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Fest',
        default: null
    },
    college:{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'College'
    },
    coordinator:{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    },
    status:{
        type:String,
        enum:['draft', 'published'],
        default:'draft'
    }

}, { timestamps: true })

module.exports = mongoose.model("events",eventSchema)