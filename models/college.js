const mongoose = require('mongoose')

const collegeSchema = mongoose.Schema({
    name:{
        type:String
    },
    address:{
        type:String
    },
    collegeId:{
        type:String
    },
    email:{
        type:String,
        
    }
})

module.exports = mongoose.model( 'College', collegeSchema )