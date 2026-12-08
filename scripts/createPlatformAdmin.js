
require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("../models/user");

const createPlatformAdmin = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI);

        const email = process.env.PLATFORM_ADMIN_EMAIL;
        const username = process.env.PLATFORM_ADMIN_USERNAME;
        const password = process.env.PLATFORM_ADMIN_PASSWORD;

        if (!email || !username || !password) {
            throw new Error("Platform Admin credentials are missing");
        }

        const existingAdmin = await User.findOne({
            role: "platformAdmin"
        });

        if (existingAdmin) {
            console.log("Platform Admin already exists");
            return;
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await User.create({
            username,
            email,
            password: hashedPassword,
            role: "platformAdmin",
            isActive: true,
            isPasswordSet: true
        });

        console.log("Platform Admin created successfully");
    } catch (error) {
        console.error("Error:", error.message);
    } finally {
        await mongoose.disconnect();
    }
};

createPlatformAdmin();
