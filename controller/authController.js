const User = require('../models/user')
const College = require('../models/college')
const bcrypt = require('bcrypt')
const utils = require('../utils/generateToken')
const jwt = require('jsonwebtoken')


/**
 * Issues a new access token from a valid refresh token.
 */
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


/**
 * Public student self-registration endpoint.
 */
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

const coordinatorLogin = async (req, res) => {
    const { email, username, password } = req.body || {}
    const loginInput = (username || email || '').trim()

    if (!loginInput || !password) {
        return res.status(400).json({
            message: "Username and password are required"
        })
    }

    const coordinatorExist = await User.findOne({
        role: 'coordinator',
        $or: [{ username: loginInput }, { email: loginInput.toLowerCase() }]
    })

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


/**
 * Unified login for all roles: accepts email (students/admins) or username (coordinators).
 */
const login = async (req, res) => {
    try {
        const { identifier, email, username, password } = req.body || {};
        const loginInput = (identifier || email || username || "").trim();

        if (!loginInput || !password) {
            return res.status(400).json({
                message: "Email or username and password are required"
            });
        }

        const account = await User.findOne({
            $or: [
                { email: loginInput.toLowerCase() },
                { username: loginInput }
            ]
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


/**
 * Generates a sequential coordinator username in the format EVT-<COLLEGE_ID>-COORD<SERIAL> (e.g. EVT-CNT1001-COORD001).
 */
const generateCoordinatorUsername = async (college) => {
    const prefix = `EVT-${college.collegeId}-COORD`;
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const existingCoords = await User.find(
        {
            college: college._id,
            role: "coordinator",
            username: { $regex: `^${escapedPrefix}\\d+$` }
        },
        { username: 1 }
    );

    let nextSerial = 1;
    for (const coord of existingCoords) {
        const serial = parseInt(coord.username.slice(prefix.length), 10);
        if (!Number.isNaN(serial) && serial >= nextSerial) {
            nextSerial = serial + 1;
        }
    }

    let candidate = `${prefix}${String(nextSerial).padStart(3, "0")}`;
    while (await User.exists({ username: candidate })) {
        nextSerial += 1;
        candidate = `${prefix}${String(nextSerial).padStart(3, "0")}`;
    }

    return candidate;
};

/**
 * Creates a coordinator account scoped to the authenticated College Admin's college.
 */
const createCoordinator = async (req, res) => {
    try {
        const { name, password } = req.body || {};

        if (!name || typeof name !== "string" || !name.trim() || !password) {
            return res.status(400).json({
                message: "Name and password are required"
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

        const college = await College.findById(collegeAdmin.college);

        if (!college) {
            return res.status(404).json({
                message: "College not found"
            });
        }

        const username = await generateCoordinatorUsername(college);
        const hashedPassword = await bcrypt.hash(password, 10);

        const coordinator = await User.create({
            name: name.trim(),
            username,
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
                name: coordinator.name,
                username: coordinator.username,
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

/**
 * Lists all coordinator accounts belonging to the authenticated College Admin's college.
 */
const getCollegeCoordinators = async (req, res) => {
    try {
        const collegeAdmin = await User.findOne({
            _id: req.user.id,
            role: 'collegeAdmin',
            isActive: true
        });

        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: "College admin is not linked to a college"
            });
        }

        const coordinators = await User.find({
            role: "coordinator",
            college: collegeAdmin.college
        })
            .select("name username role isActive createdAt")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Coordinators fetched successfully",
            data: coordinators
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

module.exports = { registerStudent, userLogin, coordinatorLogin, refreshAccessToken, login, createCoordinator, getCollegeCoordinators }