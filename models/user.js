const mongoose = require('mongoose')

/**
 * Unified user schema for all platform roles (student, coordinator, collegeAdmin, platformAdmin).
 */
const userSchema = new mongoose.Schema({
    name:{
        type:String,
        trim:true,
    },
    username:{
        type:String,
        required:true,
        trim:true,
        unique:true,
    },
    email:{
        type:String,
        // Coordinators are created with generated usernames and log in without an email
        required:function(){
            return this.role !== 'coordinator'
        },
        trim:true,
        lowercase:true,
        unique:true,
        // Sparse index allows multiple coordinator documents with no email field
        sparse:true
    },
    password:{
        type:String,
        // Password is set after approval for collegeAdmin accounts via setup token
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
    },
    isEmailVerified:{
        type:Boolean,
        default:false
    },
    emailVerificationToken:{
        type:String
    },
    emailVerificationExpires:{
        type:Date
    },
    resetPasswordToken:{
        type:String
    },
    resetPasswordExpires:{
        type:Date
    }
}, { timestamps: true })

module.exports = mongoose.model( "User", userSchema )