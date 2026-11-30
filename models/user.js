const mongoose = require('mongoose')

const userSchema = mongoose.Schema({
    username:{
        type:String,
        required:true,
        trim:true,
    },
    role:{
        type:String,
        required:true,
        default:"user",
        enum: ["student", "coordinator", "collegeAdmin", "platformAdmin"]
    },
    email:{
        type:String,
        required:true,
        unique:true
    },
    password:{
        type:String,
        required:true,
    },
    college:{
        type:objectId,
        ref:College
    },
    isActive:{
        type:Boolean,
        default:true
    }
})

module.exports = mongoose.model( "User", userSchema )