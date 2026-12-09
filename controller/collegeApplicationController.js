const crypto = require("crypto");
const mongoose = require("mongoose");
const collegeApplication = require("../models/collegeApplication");
const College = require("../models/college");
const User = require("../models/user");
const sendEmail = require("../utils/sendEmail");

/**
 * Submits a new college onboarding application; every resubmission creates a new document.
 */
const collegeRegister = async (req, res) => {
    try {
        const { collegeName, officialEmail, address, contactPerson } = req.body || {}

        if (!collegeName || !officialEmail || !address || !contactPerson) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const application = await collegeApplication.create({
            collegeName, officialEmail, address, contactPerson
        })

        res.status(201).json({
            message: "Application Submitted Successfully",
            data: application
        });
    }
    catch (err) {
        console.error(err)
        res.status(500).json({
            message: "Something went wrong"
        });
    }
}

/**
 * Lists all pending college applications (newest first) for Platform Admin review.
 */
const getApplications = async (req, res) => {
    try {
        const applications = await collegeApplication.find({ status: "pending" }).sort({ _id: -1 });

        res.status(200).json({
            message: "Pending applications fetched successfully",
            data: applications
        });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({
            message: "Something went wrong"
        });
    }
}

/**
 * Approves a pending application, creates the College & inactive College Admin, and emails a 15m setup link.
 */
const applicationApproved = async (req, res) => {
    const applicationId = req.params.id;
    let lockedApplication = null;
    let createdCollege = null;
    let createdAdmin = null;

    try {
        if (!mongoose.Types.ObjectId.isValid(applicationId)) {
            return res.status(400).json({
                message: "Invalid application ID"
            });
        }

        const existing = await collegeApplication.findById(applicationId);

        if (!existing) {
            return res.status(404).json({
                message: "Application not found"
            });
        }

        if (existing.status !== "pending") {
            return res.status(400).json({
                message: `Application is already ${existing.status}`
            });
        }

        const normalizedEmail = existing.officialEmail.trim().toLowerCase();

        const [existingCollege, existingUser] = await Promise.all([
            College.findOne({ email: normalizedEmail }),
            User.findOne({ email: normalizedEmail })
        ]);

        if (existingCollege || existingUser) {
            return res.status(409).json({
                message: "A college or user with this official email already exists"
            });
        }

        // Atomically claim the pending application to prevent concurrent duplicate approvals
        lockedApplication = await collegeApplication.findOneAndUpdate(
            { _id: applicationId, status: "pending" },
            { status: "approved" },
            { new: true, runValidators: true }
        );

        if (!lockedApplication) {
            return res.status(400).json({
                message: "Application has already been reviewed"
            });
        }

        const generatedCollegeId = `COL-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

        createdCollege = await College.create({
            name: existing.collegeName,
            address: existing.address,
            collegeId: generatedCollegeId,
            email: normalizedEmail
        });

        // Store only the SHA-256 hash so the raw token never touches the database
        const setupToken = crypto.randomBytes(32).toString("hex");
        const hashedSetupToken = crypto.createHash("sha256").update(setupToken).digest("hex");
        const setupExpires = new Date(Date.now() + 15 * 60 * 1000);

        createdAdmin = await User.create({
            username: existing.contactPerson,
            email: normalizedEmail,
            role: "collegeAdmin",
            college: createdCollege._id,
            isActive: false,
            isPasswordSet: false,
            passwordSetupToken: hashedSetupToken,
            passwordSetupExpires: setupExpires
        });

        const baseUrl = process.env.FRONTEND_URL || process.env.ORIGIN || "http://localhost:5173";
        const setupLink = `${baseUrl.replace(/\/$/, "")}/set-password/${setupToken}`;

        await sendEmail({
            to: normalizedEmail,
            subject: "Evento - Complete Your College Admin Account Setup",
            text: `Your college (${existing.collegeName}) has been approved on Evento. Set your password within 15 minutes using this link: ${setupLink}`,
            html: `<p>Your college (<strong>${existing.collegeName}</strong>) has been approved on Evento.</p><p>Click the link below to set your password and activate your College Admin account (valid for 15 minutes):</p><p><a href="${setupLink}">${setupLink}</a></p>`
        });

        res.status(200).json({
            message: "Application approved, college created, and password setup email sent",
            data: {
                application: lockedApplication,
                college: createdCollege,
                collegeAdmin: {
                    id: createdAdmin._id,
                    username: createdAdmin.username,
                    email: createdAdmin.email,
                    role: createdAdmin.role,
                    college: createdAdmin.college
                }
            }
        });
    }
    catch (err) {
        // Roll back created records if any downstream step (e.g., email delivery) fails
        if (createdAdmin) {
            await User.findByIdAndDelete(createdAdmin._id).catch(() => {});
        }
        if (createdCollege) {
            await College.findByIdAndDelete(createdCollege._id).catch(() => {});
        }
        if (lockedApplication) {
            await collegeApplication.findByIdAndUpdate(applicationId, { status: "pending" }).catch(() => {});
        }
        console.error(err);
        res.status(500).json({
            message: "Something went wrong"
        });
    }
}

/**
 * Rejects a pending application while preserving the record for audit history.
 */
const applicationReject = async (req, res) => {
    try {
        const applicationId = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(applicationId)) {
            return res.status(400).json({
                message: "Invalid application ID"
            });
        }

        const existing = await collegeApplication.findById(applicationId);

        if (!existing) {
            return res.status(404).json({
                message: "Application not found"
            });
        }

        if (existing.status !== "pending") {
            return res.status(400).json({
                message: `Application is already ${existing.status}`
            });
        }

        const application = await collegeApplication.findOneAndUpdate(
            { _id: applicationId, status: "pending" },
            { status: "rejected" },
            { new: true, runValidators: true }
        );

        if (!application) {
            return res.status(400).json({
                message: "Application has already been reviewed"
            });
        }

        res.status(200).json({
            message: "Application Rejected",
            data: application
        });
    }
    catch (err) {
        console.log(err);
        res.status(500).json({
            message: "Something went wrong"
        });
    }
}

module.exports = { collegeRegister, getApplications, applicationApproved, applicationReject }

