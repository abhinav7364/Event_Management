require('dotenv').config()

const jwt = require('jsonwebtoken')

const generateAccessToken = (id)=> {
    return jwt.sign({ id, type: "access" }, process.env.JWT_SECRET, { expiresIn: "5m"})
}

const generateRefreshToken = (id)=> {
    return jwt.sign({ id, type: "refresh" }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d"})
}

module.exports = { generateAccessToken , generateRefreshToken }