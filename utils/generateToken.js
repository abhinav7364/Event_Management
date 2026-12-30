require('dotenv').config()

const crypto = require('crypto')
const jwt = require('jsonwebtoken')

/**
 * Signs a short-lived JWT access token tagged with type "access" to prevent refresh token reuse.
 */
const generateAccessToken = (id, role) => {
    try {
        return jwt.sign({ id, role, type: "access" }, process.env.JWT_SECRET, { expiresIn: "1m" })
    }
    catch (error) {
        console.error(error)
    }
}

/**
 * Signs a long-lived JWT refresh token tagged with type "refresh" and a unique jti using a separate secret.
 */
const generateRefreshToken = (id, role) => {
    try {
        return jwt.sign(
            { id, role, type: "refresh", jti: crypto.randomUUID() },
            process.env.JWT_REFRESH_SECRET,
            { expiresIn: "7d" }
        )
    }
    catch (error) {
        console.error(error)
    }

}

module.exports = { generateAccessToken, generateRefreshToken }