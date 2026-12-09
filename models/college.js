const mongoose = require('mongoose')

/**
 * Verified college record created when a Platform Admin approves a college application.
 */
const collegeSchema = new mongoose.Schema({
    name:{
        type:String,
        required:true
    },
    address:{
        type:String
    },
    collegeId:{
        type:String,
        required:true,
        unique:true
    },
    email:{
        type:String,
        required:true   
    }
}, { timestamps: true })

module.exports = mongoose.model( 'College', collegeSchema )