const crypto = require("crypto");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const collegeApplication = require("../models/collegeApplication");
const College = require("../models/college");
const User = require("../models/user");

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

const applicationApproved = async (req, res) => {
    const applicationId = req.params.id;
    let lockedApplication = null;
    let createdCollege = null;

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

        const temporaryPassword = crypto.randomBytes(8).toString("hex");
        const hashedPassword = await bcrypt.hash(temporaryPassword, 10);

        const collegeAdmin = await User.create({
            username: existing.contactPerson,
            email: normalizedEmail,
            password: hashedPassword,
            role: "collegeAdmin",
            college: createdCollege._id
        });

        res.status(200).json({
            message: "Application approved, college and college admin created",
            data: {
                application: lockedApplication,
                college: createdCollege,
                collegeAdmin: {
                    id: collegeAdmin._id,
                    username: collegeAdmin.username,
                    email: collegeAdmin.email,
                    role: collegeAdmin.role,
                    college: collegeAdmin.college,
                    temporaryPassword
                }
            }
        });
    }
    catch (err) {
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

