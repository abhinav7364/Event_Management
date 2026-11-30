require('dotenv').config()

const jwt = require('jsonwebtoken')

const generateAccessToken = (id , role)=> {
    try{
        return jwt.sign({ id, role, type: "access" }, process.env.JWT_SECRET, { expiresIn: "5d"})
    }
    catch(error){
        console.error(error)
    }
}

const generateRefreshToken = (id , role)=> {
    try{
        return jwt.sign({ id, role, type: "refresh" }, process.env.JWT_REFRESH_SECRET, { expiresIn: "30d"})
    }
    catch(error){
        console.error(error)
    }
    
}

module.exports = { generateAccessToken , generateRefreshToken }