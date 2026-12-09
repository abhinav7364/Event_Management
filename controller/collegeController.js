const mongoose = require('mongoose');
const College = require('../models/college');
const Fest = require('../models/fest');
const Event = require('../models/event');
const User = require('../models/user');

/**
 * Lists all verified colleges for public discovery (without exposing private contact emails).
 */
const getPublicColleges = async (req, res) => {
    try {
        const colleges = await College.find({})
            .select('name address collegeId createdAt')
            .sort({ name: 1 });

        return res.status(200).json({
            message: 'Colleges fetched successfully',
            data: colleges
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Fetches a single public college profile along with its published fests and events.
 */
const getPublicCollegeById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid college ID'
            });
        }

        const college = await College.findById(id).select('name address collegeId createdAt');

        if (!college) {
            return res.status(404).json({
                message: 'College not found'
            });
        }

        const publishedFests = await Fest.find({
            college: college._id,
            status: 'published'
        }).sort({ startDate: 1 });

        const publishedFestIds = publishedFests.map((f) => f._id);

        const publishedEvents = await Event.find({
            college: college._id,
            status: 'published',
            $or: [
                { fest: null },
                { fest: { $in: publishedFestIds } }
            ]
        })
            .populate('fest', 'title status')
            .sort({ date: 1 });

        return res.status(200).json({
            message: 'College profile fetched successfully',
            data: {
                college,
                fests: publishedFests,
                events: publishedEvents
            }
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Updates the authenticated College Admin's own college profile.
 */
const updateCollegeProfile = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid college ID'
            });
        }

        const collegeAdmin = await User.findOne({
            _id: req.user.id,
            role: 'collegeAdmin',
            isActive: true
        });

        if (!collegeAdmin || !collegeAdmin.college || String(collegeAdmin.college) !== String(id)) {
            return res.status(403).json({
                message: 'Access denied: you can only update your own college profile'
            });
        }

        const college = await College.findById(id);
        if (!college) {
            return res.status(404).json({
                message: 'College not found'
            });
        }

        const { name, address, email } = req.body || {};

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: 'College name cannot be empty' });
            }
            college.name = name.trim();
        }

        if (address !== undefined) {
            college.address = typeof address === 'string' ? address.trim() : '';
        }

        if (email !== undefined) {
            if (typeof email !== 'string' || !email.trim()) {
                return res.status(400).json({ message: 'College email cannot be empty' });
            }
            college.email = email.trim().toLowerCase();
        }

        await college.save();

        return res.status(200).json({
            message: 'College profile updated successfully',
            data: college
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

module.exports = { getPublicColleges, getPublicCollegeById, updateCollegeProfile };
