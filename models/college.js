const mongoose = require('mongoose')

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
})

module.exports = mongoose.model( 'College', collegeSchema )