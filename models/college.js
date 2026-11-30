const mongoose = require('mongoose')

const collegeSchema = mongoose.Schema({
    email:{
        type:String,
        required:true,
    },
    password:{
        type:String,
        required:true,
    },
    name:{
        type:String
    },
    address:{
        type:String
    },
    collegeId:{
        type:String
    }
})

module.exports = mongoose.model( 'colleges', collegeSchema )