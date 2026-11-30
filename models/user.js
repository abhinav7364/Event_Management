const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
    username:{
        type:String,
        required:true,
        trim:true,
    },
    email:{
        type:String,
        required:true,
        trim:true,
        lowercase:true,
        unique:true
    },
    password:{
        type:String,
        required:true    
    },
    role:{
        type:String,
        required:true,
        default:"user",
        enum: ["student", "coordinator", "collegeAdmin", "platformAdmin"]
    },    
    college:{
        type:mongoose.Schema.Types.ObjectId,
        ref:College
    },
    isActive:{
        type:Boolean,
        default:true
    }
})

module.exports = mongoose.model( "User", userSchema )