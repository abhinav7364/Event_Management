const User = require('../models/user')
const Coordinator = require('../models/coordinator')
const bcrypt = require('bcrypt')
const utils = require('../utils/generateToken')
const jwt = require('jsonwebtoken')


const refreshAccessToken = (req, res) => {
    try {
        const refresh = req.body.refreshtoken;

        if (!refresh) {
            return res.status(404).json({
                message: "Token is required",
            })
        }

        const decode = jwt.verify(
            refresh, process.env.JWT_REFRESH_SECRET
        )

        if (decode.type !== "refresh") {
            return res.status(401).json({
                message: "Invalid refresh token"
            })
        }

        const accesstoken = utils.generateAccessToken(
            decode.id,
            decode.role
        )

        res.status(200).json({
            accesstoken
        })
    }
    catch (error) {
        console.error(error)

        return res.status(401).json({
            message: "Invalid or expired refresh token",
        })
    }
}


const registerStudent = async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const existingUser = await User.findOne({
            email: email.toLowerCase().trim()
        });

        if (existingUser) {
            return res.status(409).json({
                message: "Email already registered"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newStudent = await User.create({
            username: username.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            role: "student",
            isActive: true,
            isPasswordSet: true
        });

        return res.status(201).json({
            message: "Student registered successfully",
            user: {
                id: newStudent._id,
                username: newStudent.username,
                email: newStudent.email,
                role: newStudent.role
            }
        });

    } catch (error) {
        console.error("Student registration error:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};


const userLogin = async (req, res) => {
    const { email, password, } = req.body

    const userExist = await User.findOne({ email })

    if (!userExist) {
        return res.status(400).json({
            message: "Invalid Credentials"
        })
    }

    const ispassword = await bcrypt.compare(password, userExist.password)

    if (ispassword) {

        const accesstoken = utils.generateAccessToken(
            userExist._id,
            'user'
        )
        const refreshtoken = utils.generateRefreshToken(
            userExist._id,
            'user'
        )

        return res.status(200).json({
            message: "Login Succesful",
            accesstoken,
            refreshtoken
        })
    }

    res.status(400).json({
        message: "Invalid Credentials"
    })
}

// coordinator 

const registerCoordinator = async (req, res) => {
    try {
        const { username, email, password } = req.body || {}

        if (!username || !email || !password) {
            return res.status(400).json({
                message: "All fields are required"
            })
        }

        const normalizedEmail = email.trim().toLowerCase()
        const coordinatorExist = await User.findOne({ email: normalizedEmail })

        if (coordinatorExist) {
            console.log("user already exsits")

            return res.status(400).json({
                message: "User already Exists"
            })
        }

        const role = 'coordinator'

        const hashpassword = await bcrypt.hash(password, 10)
        const newCoordinator = await User.create({
            username,
            role,
            email: normalizedEmail,
            password: hashpassword,
            isPasswordSet: true
        })

        const accesstoken = utils.generateAccessToken(
            newCoordinator._id,
            role
        )
        const refreshtoken = utils.generateRefreshToken(
            newCoordinator._id,
            role
        )

        res.status(200).json({
            message: "User created",
            username: newCoordinator.username,
            accesstoken,
            refreshtoken
        })
    }
    catch (error) {
        console.error(error)
        res.status(500).json({
            message: "Something went wrong"
        })
    }
}

const coordinatorLogin = async (req, res) => {
    const { email, password } = req.body

    const coordinatorExist = await Coordinator.findOne({ email })

    if (!coordinatorExist) {
        return res.status(400).json({
            message: "Invalid Credentials"
        })
    }

    const ispassword = await bcrypt.compare(password, coordinatorExist.password)

    if (!ispassword) {
        return res.status(400).json({
            message: "Invalid Credentials"
        })
    }

    const accesstoken = utils.generateAccessToken(coordinatorExist._id,
        'coordinator'
    )
    const refreshtoken = utils.generateRefreshToken(coordinatorExist._id,
        'coordinator'
    )

    return res.status(200).json({
        message: "Login Successful",
        accesstoken,
        refreshtoken
    })
}

// Login


const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }

        const account = await User.findOne({
            email: email.toLowerCase().trim()
        });

        if (!account || !account.password) {
            return res.status(400).json({
                message: "Invalid Credentials"
            });
        }

        if (!account.isActive) {
            return res.status(403).json({
                message: "Your account is inactive"
            });
        }

        if (!account.isPasswordSet) {
            return res.status(403).json({
                message: "Please complete your password setup"
            });
        }

        const isPassword = await bcrypt.compare(
            password,
            account.password
        );

        if (!isPassword) {
            return res.status(400).json({
                message: "Invalid Credentials"
            });
        }

        const role = account.role;

        const accesstoken = utils.generateAccessToken(
            account._id,
            role
        );

        const refreshtoken = utils.generateRefreshToken(
            account._id,
            role
        );

        return res.status(200).json({
            message: "Login Successful",
            role,
            accesstoken,
            refreshtoken
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};


const createCoordinator = async (req, res) => {
    try {
        const { username, email, password } = req.body || {};

        if (!username || !email || !password) {
            return res.status(400).json({
                message: "Username, email, and password are required"
            });
        }

        if (typeof password !== "string" || password.trim().length < 6) {
            return res.status(400).json({
                message: "Password must be at least 6 characters"
            });
        }

        const collegeAdmin = await User.findById(req.user.id);

        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: "College admin is not linked to a college"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });

        if (existingUser) {
            return res.status(409).json({
                message: "User with this email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const coordinator = await User.create({
            username: username.trim(),
            email: normalizedEmail,
            password: hashedPassword,
            role: "coordinator",
            college: collegeAdmin.college,
            isPasswordSet: true,
            isActive: true
        });

        return res.status(201).json({
            message: "Coordinator account created successfully",
            data: {
                id: coordinator._id,
                username: coordinator.username,
                email: coordinator.email,
                role: coordinator.role,
                college: coordinator.college,
                isActive: coordinator.isActive
            }
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

module.exports = { registerStudent, userLogin, registerCoordinator, coordinatorLogin, refreshAccessToken, login, createCoordinator }