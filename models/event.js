const mongoose = require('mongoose')
const coordinator = require('./coordinator')

const eventSchema = mongoose.Schema({
    title:{
        type:String,
        required:true
    },
    place:{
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
        required:true
    }
    // image:{
    //     type:String
    // }

})

module.exports = mongoose.model("events",eventSchema)