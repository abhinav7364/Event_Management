const mongoose = require("mongoose");

const connectDB = async()=>{ 
    try{
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("Connection Successful");
    }
    catch(error){
        console.error("Connection Error:", error.message);
        throw error;
    }
}

module.exports = connectDB