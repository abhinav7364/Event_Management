const collegeApplication = require("../models/collegeApplication");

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

const reviewApplication = async (req, res, targetStatus, successMessage) => {
    try {
        const applicationId = req.params.id
        const existing = await collegeApplication.findById(applicationId)

        if (!existing) {
            return res.status(404).json({
                message: "Application not found"
            })
        }

        if (existing.status !== "pending") {
            return res.status(400).json({
                message: `Application is already ${existing.status}`
            })
        }

        const application = await collegeApplication.findOneAndUpdate(
            { _id: applicationId, status: "pending" },
            { status: targetStatus },
            { new: true, runValidators: true }
        )

        if (!application) {
            return res.status(400).json({
                message: "Application has already been reviewed"
            })
        }

        res.status(200).json({
            message: successMessage,
            data: application
        })
    }
    catch (err) {
        console.log(err);
        res.status(500).json({
            message: "Something went wrong"
        })
    }
}

const applicationApproved = (req, res) =>
    reviewApplication(req, res, "approved", "Application Approved")

const applicationReject = (req, res) =>
    reviewApplication(req, res, "rejected", "Application Rejected")
module.exports = { collegeRegister, applicationApproved, applicationReject }

