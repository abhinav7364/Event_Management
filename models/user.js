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
        default:"user"
    },
    email:{
        type:String,
        required:true,
    },
    password:{
        type:String,
        required:true,
    }
})

module.exports = mongoose.model("User",userSchema)