const mongoose = require('mongoose')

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
    // image:{
    //     type:String
    // }

})

module.exports = mongoose.model("events",eventSchema)