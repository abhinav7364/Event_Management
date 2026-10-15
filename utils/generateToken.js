require('dotenv').config()

const jwt = require('jsonwebtoken')

const generateAccessToken = (id , role)=> {
    return jwt.sign({ id, role, type: "access" }, process.env.JWT_SECRET, { expiresIn: "15m"})
}

const generateRefreshToken = (id)=> {
    return jwt.sign({ id, role, type: "refresh" }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d"})
}

module.exports = { generateAccessToken , generateRefreshToken }