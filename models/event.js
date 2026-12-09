const mongoose = require('mongoose')
const coordinator = require('./coordinator')

/**
 * Event schema representing college fest or standalone events managed by a coordinator.
 */
const eventSchema = new mongoose.Schema({
    title:{
        type:String,
        required:true
    },
    venue:{
        type:String,
        required:true
    },
    date:{
        type:String,
        required:true
    },
    time:{
        type:String,
    },
    description:{
        type:String
    },
    coordinator:{
        type: mongoose.Schema.Types.ObjectId,
        ref: coordinator,
    }

})

module.exports = mongoose.model("events",eventSchema)