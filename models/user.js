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
        required:function(){
            return this.isPasswordSet
        }
    },
    role:{
        type:String,
        required:true,
        enum: ["student", "coordinator", "collegeAdmin", "platformAdmin"]
    },    
    college:{
        type:mongoose.Schema.Types.ObjectId,
        ref:'College'
    },
    isActive:{
        type:Boolean,
        default:true
    },
    passwordSetupToken:{
        type:String
    },
    passwordSetupExpires:{
        type:Date
    },
    isPasswordSet:{
        type:Boolean,
        default:false
    }
})

module.exports = mongoose.model( "User", userSchema )