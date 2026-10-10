const mongoose = require("mongoose");

const connectdb = async()=>{ 
    try{
        await mongoose.connect(process.env.MONGODB_URI)
        console.log("Connection Successful")
    }
    catch(error){
        console.log("Connection Error:", error.message)
        console.log(error)
    }
}

module.exports = connectdb