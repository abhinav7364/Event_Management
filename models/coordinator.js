const mongoose = require('mongoose')

/**
 * Legacy coordinator schema; new coordinator accounts are stored in the unified User model.
 */
const coordinatorSchema = new mongoose.Schema({
    username:{
        type:String,
        required:true,
        trim:true,
    },
    role:{
        type:String,
        required:true,
        default:"coordinator"
    },
    email:{
        type:String,
        required:true,
        trim:true
    },
    password:{
        type:String,
        required:true,
    },
    institute:{
        type:String,
        // required:true,
        trim:true
    },
    address:{
        type:String,
    },
    pin_code:{
        type:String,
    }
});

module.exports = mongoose.model("coordinator",coordinatorSchema)