require('dotenv').config()

const jwt = require('jsonwebtoken')

const genearteaccesstoken = (id)=> {
    return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "5m"})
}

const genearteRefreshtoken = (id)=> {
    return jwt.sign({ id }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d"})
}

module.exports = { genearteaccesstoken , genearteRefreshtoken }