const mongoose = require('mongoose')

const applicationSchema = new mongoose.Schema({
    collegeName:{
        type:String,
    },
    officialEmail:{
        type:String
    },
    address:{ 
        type:String
    },
    contactPerson:{ 
        type:String
    },
    status: {
        type: String,
        enum: ["pending", "approved", "rejected"],
        default: "pending"
    }
});

module.exports = mongoose.model('collegeApplication', applicationSchema)

