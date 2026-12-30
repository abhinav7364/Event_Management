const crypto = require('crypto')
const mongoose = require('mongoose')
const User = require('../models/user')
const College = require('../models/college')
const RefreshSession = require('../models/refreshSession')
const bcrypt = require('bcrypt')
const utils = require('../utils/generateToken')
const jwt = require('jsonwebtoken')
const sendEmail = require('../utils/sendEmail')
const {
    REFRESH_COOKIE_NAME,
    REFRESH_TOKEN_TTL_MS,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions
} = require('../config/cookies')

const hashToken = (token) =>
    crypto.createHash('sha256').update(token).digest('hex')

/**
 * Generates an access + refresh token pair, stores the hashed refresh session, and sets the HttpOnly cookie.
 */
const issueAuthSession = async (res, userId, role, req) => {
    const accesstoken = utils.generateAccessToken(userId, role)
    const refreshtoken = utils.generateRefreshToken(userId, role)

    await RefreshSession.create({
        user: userId,
        tokenHash: hashToken(refreshtoken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        userAgent: typeof req.get === 'function' ? (req.get('user-agent') || '') : ''
    })

    res.cookie(REFRESH_COOKIE_NAME, refreshtoken, getRefreshCookieOptions())

    return { accesstoken }
}

/**
 * Issues a new access token from a valid HttpOnly refresh-token cookie and rotates the session.
 */
const refreshAccessToken = async (req, res) => {
    try {
        const refresh = req.cookies?.[REFRESH_COOKIE_NAME]

        if (!refresh) {
            return res.status(401).json({
                message: "Refresh token is required",
            })
        }

        const decode = jwt.verify(
            refresh, process.env.JWT_REFRESH_SECRET
        )

        if (decode.type !== "refresh") {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())
            return res.status(401).json({
                message: "Invalid refresh token"
            })
        }

        const session = await RefreshSession.findOneAndUpdate(
            {
                tokenHash: hashToken(refresh),
                revokedAt: null,
                expiresAt: { $gt: new Date() }
            },
            { $set: { revokedAt: new Date() } },
            { returnDocument: 'before' }
        )

        if (!session) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())
            return res.status(401).json({
                message: "Invalid or expired refresh token"
            })
        }

        if (!decode.id || session.user.toString() !== String(decode.id)) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())
            return res.status(401).json({
                message: "Invalid refresh token"
            })
        }

        const account = await User.findById(session.user).select('role isActive')
        if (!account || !account.isActive) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())
            return res.status(401).json({
                message: "Account is inactive or unavailable"
            })
        }

        if (decode.role !== account.role) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())
            return res.status(401).json({
                message: "Invalid refresh token"
            })
        }

        const { accesstoken } = await issueAuthSession(res, account._id, account.role, req)

        return res.status(200).json({
            accesstoken
        })
    }
    catch (error) {
        console.error(error)
        res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions())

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
        const rawVerifyToken = crypto.randomBytes(32).toString('hex');

        const newStudent = await User.create({
            username: username.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            role: "student",
            isActive: true,
            isPasswordSet: true,
            isEmailVerified: false,
            emailVerificationToken: hashToken(rawVerifyToken),
            emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000)
        });

        if (process.env.SMTP_HOST) {
            const baseUrl = (process.env.FRONTEND_URL || process.env.ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
            const verifyLink = `${baseUrl}/verify-email/${rawVerifyToken}`;
            await sendEmail({
                to: newStudent.email,
                subject: 'Evento - Verify Your Email Address',
                text: `Welcome to Evento! Verify your email within 24 hours: ${verifyLink}`,
                html: `<p>Welcome to Evento!</p><p>Click the link below to verify your email address (valid for 24 hours):</p><p><a href="${verifyLink}">${verifyLink}</a></p>`
            }).catch((mailErr) => console.error('Verification email error:', mailErr));
        }

        return res.status(201).json({
            message: "Student registered successfully",
            user: {
                id: newStudent._id,
                username: newStudent.username,
                email: newStudent.email,
                role: newStudent.role,
                isEmailVerified: newStudent.isEmailVerified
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
    try {
        const { email, password } = req.body || {}

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required"
            })
        }

        const userExist = await User.findOne({ email: String(email).trim().toLowerCase() })

        if (!userExist || !userExist.password) {
            return res.status(400).json({
                message: "Invalid Credentials"
            })
        }

        if (!userExist.isActive) {
            return res.status(403).json({
                message: "Your account is inactive"
            })
        }

        const ispassword = await bcrypt.compare(password, userExist.password)

        if (!ispassword) {
            return res.status(400).json({
                message: "Invalid Credentials"
            })
        }

        const { accesstoken } = await issueAuthSession(res, userExist._id, userExist.role, req)

        return res.status(200).json({
            message: "Login Succesful",
            role: userExist.role,
            accesstoken
        })
    } catch (error) {
        console.error(error)
        return res.status(500).json({
            message: "Something went wrong"
        })
    }
}

const coordinatorLogin = async (req, res) => {
    try {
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

        if (!coordinatorExist || !coordinatorExist.password) {
            return res.status(400).json({
                message: "Invalid Credentials"
            })
        }

        if (!coordinatorExist.isActive) {
            return res.status(403).json({
                message: "Your account is inactive"
            })
        }

        const ispassword = await bcrypt.compare(password, coordinatorExist.password)

        if (!ispassword) {
            return res.status(400).json({
                message: "Invalid Credentials"
            })
        }

        const { accesstoken } = await issueAuthSession(res, coordinatorExist._id, 'coordinator', req)

        return res.status(200).json({
            message: "Login Successful",
            role: 'coordinator',
            accesstoken
        })
    } catch (error) {
        console.error(error)
        return res.status(500).json({
            message: "Something went wrong"
        })
    }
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

        const { accesstoken } = await issueAuthSession(res, account._id, role, req);

        return res.status(200).json({
            message: "Login Successful",
            role,
            accesstoken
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

/**
 * Updates a coordinator account (name, isActive, or password) within the College Admin's college.
 */
const updateCoordinator = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid coordinator ID" });
        }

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

        const coordinator = await User.findOne({
            _id: id,
            role: 'coordinator',
            college: collegeAdmin.college
        });

        if (!coordinator) {
            return res.status(404).json({
                message: "Coordinator not found in your college"
            });
        }

        const { name, isActive, password } = req.body || {};

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: "Name cannot be empty" });
            }
            coordinator.name = name.trim();
        }

        if (isActive !== undefined) {
            if (typeof isActive !== 'boolean') {
                return res.status(400).json({ message: "isActive must be a boolean" });
            }
            coordinator.isActive = isActive;
        }

        if (password !== undefined) {
            if (typeof password !== 'string' || password.trim().length < 6) {
                return res.status(400).json({ message: "Password must be at least 6 characters" });
            }
            coordinator.password = await bcrypt.hash(password, 10);
        }

        await coordinator.save();

        return res.status(200).json({
            message: "Coordinator updated successfully",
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
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/**
 * Returns the authenticated user's profile (excluding sensitive fields).
 */
const getMe = async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .select('-password -passwordSetupToken -passwordSetupExpires -emailVerificationToken -emailVerificationExpires -resetPasswordToken -resetPasswordExpires')
            .populate('college', 'name collegeId');

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        return res.status(200).json({
            message: "Profile fetched successfully",
            data: user
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/**
 * Updates basic profile fields (name, username) for the authenticated user.
 */
const updateMe = async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const { name, username } = req.body || {};

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: "Name cannot be empty" });
            }
            user.name = name.trim();
        }

        if (username !== undefined) {
            if (user.role === 'coordinator') {
                return res.status(403).json({ message: "Coordinator usernames are system-generated and cannot be changed" });
            }
            if (typeof username !== 'string' || !username.trim()) {
                return res.status(400).json({ message: "Username cannot be empty" });
            }
            user.username = username.trim();
        }

        await user.save();

        return res.status(200).json({
            message: "Profile updated successfully",
            data: {
                id: user._id,
                name: user.name,
                username: user.username,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        if (error && error.code === 11000) {
            return res.status(409).json({ message: "Username is already taken" });
        }
        console.error(error);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/**
 * Revokes the current refresh session (if present) and clears the refreshToken HttpOnly cookie.
 */
const logout = async (req, res) => {
    const refresh = req.cookies?.[REFRESH_COOKIE_NAME];
    res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());

    if (!refresh) {
        return res.status(200).json({ message: "Logged out successfully" });
    }

    try {
        await RefreshSession.updateOne(
            { tokenHash: hashToken(refresh), revokedAt: null },
            { $set: { revokedAt: new Date() } }
        );
        return res.status(200).json({ message: "Logged out successfully" });
    } catch (error) {
        console.error('Logout session revocation error:', error);
        return res.status(500).json({ message: "Failed to revoke refresh session" });
    }
};

/**
 * Verifies a student's email using the single-use verification token.
 */
const verifyEmail = async (req, res) => {
    try {
        const { token } = req.params;
        if (!token) {
            return res.status(400).json({ message: "Verification token is required" });
        }

        const user = await User.findOne({
            emailVerificationToken: hashToken(token),
            emailVerificationExpires: { $gt: Date.now() },
            isEmailVerified: false
        });

        if (!user) {
            return res.status(400).json({ message: "Invalid or expired verification token" });
        }

        user.isEmailVerified = true;
        user.emailVerificationToken = undefined;
        user.emailVerificationExpires = undefined;
        await user.save();

        return res.status(200).json({ message: "Email verified successfully" });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/**
 * Issues a password reset link (15-minute expiry) to a user's email without leaking account existence.
 */
const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body || {};
        if (!email || typeof email !== 'string' || !email.trim()) {
            return res.status(400).json({ message: "Email is required" });
        }

        const user = await User.findOne({ email: email.trim().toLowerCase() });

        if (user && user.isActive) {
            const rawToken = crypto.randomBytes(32).toString('hex');
            user.resetPasswordToken = hashToken(rawToken);
            user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
            await user.save();

            const baseUrl = (process.env.FRONTEND_URL || process.env.ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
            const resetLink = `${baseUrl}/reset-password/${rawToken}`;

            await sendEmail({
                to: user.email,
                subject: 'Evento - Password Reset Request',
                text: `Reset your Evento password within 15 minutes: ${resetLink}`,
                html: `<p>You requested a password reset on Evento.</p><p>Click the link below to reset your password (valid for 15 minutes):</p><p><a href="${resetLink}">${resetLink}</a></p>`
            });
        }

        return res.status(200).json({
            message: "If an account with that email exists, a password reset link has been sent"
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/**
 * Resets a user's password using a valid single-use reset token.
 */
const resetPassword = async (req, res) => {
    try {
        const token = req.params.token || req.body?.token;
        const { password } = req.body || {};

        if (!token) {
            return res.status(400).json({ message: "Reset token is required" });
        }

        if (!password || typeof password !== 'string' || password.trim().length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters" });
        }

        const user = await User.findOne({
            resetPasswordToken: hashToken(token),
            resetPasswordExpires: { $gt: Date.now() }
        });

        if (!user) {
            return res.status(400).json({ message: "Invalid or expired reset token" });
        }

        user.password = await bcrypt.hash(password, 10);
        user.isPasswordSet = true;
        user.resetPasswordToken = undefined;
        user.resetPasswordExpires = undefined;
        await user.save();

        return res.status(200).json({ message: "Password reset successfully" });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

module.exports = {
    registerStudent,
    userLogin,
    coordinatorLogin,
    refreshAccessToken,
    login,
    createCoordinator,
    getCollegeCoordinators,
    updateCoordinator,
    getMe,
    updateMe,
    logout,
    verifyEmail,
    forgotPassword,
    resetPassword
}