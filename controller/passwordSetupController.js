const crypto = require("crypto");
const bcrypt = require("bcrypt");
const User = require("../models/user");

/**
 * Hashes a raw setup token with SHA-256 to match the stored passwordSetupToken.
 */
const hashSetupToken = (token) =>
    crypto.createHash("sha256").update(token).digest("hex");

/**
 * Finds an unactivated user matching an unexpired setup token.
 */
const findValidSetupUser = (token) => {
    const hashedToken = hashSetupToken(token);
    return User.findOne({
        passwordSetupToken: hashedToken,
        passwordSetupExpires: { $gt: Date.now() },
        isPasswordSet: false
    });
};

/**
 * Validates a password setup token before rendering the frontend password setup form.
 */
const verifySetupToken = async (req, res) => {
    try {
        const { token } = req.params;

        if (!token) {
            return res.status(400).json({
                message: "Setup token is required"
            });
        }

        const user = await findValidSetupUser(token);

        if (!user) {
            return res.status(400).json({
                message: "Invalid or expired setup token"
            });
        }

        res.status(200).json({
            message: "Setup token is valid",
            data: {
                email: user.email,
                username: user.username
            }
        });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Sets the College Admin's password, activates the account, and invalidates the single-use token.
 */
const setCollegeAdminPassword = async (req, res) => {
    try {
        const { token } = req.params;
        const { password } = req.body || {};

        if (!token) {
            return res.status(400).json({
                message: "Setup token is required"
            });
        }

        if (!password || typeof password !== "string" || password.trim().length < 6) {
            return res.status(400).json({
                message: "Password is required and must be at least 6 characters"
            });
        }

        const user = await findValidSetupUser(token);

        if (!user) {
            return res.status(400).json({
                message: "Invalid or expired setup token"
            });
        }

        user.password = await bcrypt.hash(password, 10);
        user.isPasswordSet = true;
        user.isActive = true;
        user.passwordSetupToken = undefined;
        user.passwordSetupExpires = undefined;

        await user.save();

        res.status(200).json({
            message: "Password set successfully. Account is now active."
        });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({
            message: "Something went wrong"
        });
    }
};

module.exports = { verifySetupToken, setCollegeAdminPassword };
