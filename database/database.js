const mongoose = require("mongoose");

const connectdb = async()=>{
    try{
        await mongoose.connect(process.env.MONGO)
        console.log("Connection Successful")
    }
    catch(error){
        console.log("Connection error")
        console.log(error)
    }
}

module.exports = connectdb