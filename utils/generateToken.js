require('dotenv').config()

const jwt = require('jsonwebtoken')

const genearteAccessToken = (id)=> {
    return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "5m"})
}

const genearteRefreshToken = (id)=> {
    return jwt.sign({ id }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d"})
}

module.exports = { genearteAccessToken , genearteRefreshToken }