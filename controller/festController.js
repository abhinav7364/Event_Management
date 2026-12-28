const mongoose = require('mongoose');
const Fest = require('../models/fest');
const User = require('../models/user');
const CoordinatorAssignment = require('../models/coordinatorAssignment');
const uploadToCloudinary = require('../utils/uploadToCloudinary');
const cloudinary = require('../config/cloudinary');

const getActiveCollegeAdmin = (userId) =>
    User.findOne({ _id: userId, role: 'collegeAdmin', isActive: true });

/**
 * Checks whether the authenticated user (active College Admin of the fest's college or an active assigned fest coordinator)
 * is authorized to manage the given fest.
 */
const canManageFest = async (userId, userRole, fest) => {
    if (userRole === 'collegeAdmin') {
        const admin = await getActiveCollegeAdmin(userId);
        return Boolean(admin && admin.college && admin.college.toString() === fest.college.toString());
    }

    if (userRole === 'coordinator') {
        const coordinator = await User.findOne({ _id: userId, role: 'coordinator', isActive: true });
        if (!coordinator || !coordinator.college || !fest.college) return false;
        if (coordinator.college.toString() !== fest.college.toString()) return false;

        const assigned = await CoordinatorAssignment.exists({
            coordinator: coordinator._id,
            college: coordinator.college,
            fest: fest._id,
            event: null,
            assignmentType: 'fest',
            isActive: true
        });
        return Boolean(assigned);
    }

    return false;
};

/**
 * Creates a new fest scoped to the authenticated College Admin's college.
 */
const createFest = async (req, res) => {
    try {
        const { title, description, startDate, endDate, venue } = req.body || {};

        if (!title || typeof title !== 'string' || !title.trim() || !startDate || !endDate) {
            return res.status(400).json({
                message: 'Title, startDate, and endDate are required'
            });
        }

        const start = new Date(startDate);
        const end = new Date(endDate);

        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
            return res.status(400).json({
                message: 'Invalid startDate or endDate'
            });
        }

        if (end < start) {
            return res.status(400).json({
                message: 'endDate must be on or after startDate'
            });
        }

        const collegeAdmin = await getActiveCollegeAdmin(req.user.id);

        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: 'College admin is not linked to a college'
            });
        }

        let uploadedBanner = null;
        if (req.file) {
            uploadedBanner = await uploadToCloudinary(req.file.buffer, 'evento/fests');
        }

        const fest = await Fest.create({
            title: title.trim(),
            description,
            startDate: start,
            endDate: end,
            venue,
            ...(uploadedBanner ? { banner: uploadedBanner.url, bannerPublicId: uploadedBanner.publicId } : {}),
            college: collegeAdmin.college,
            createdBy: collegeAdmin._id
        });

        return res.status(201).json({
            message: 'Fest created successfully',
            data: fest
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Lists published fests for public discovery (with optional college filter).
 */
const getPublishedFests = async (req, res) => {
    try {
        const filter = { status: 'published' };

        if (req.query.college) {
            if (!mongoose.Types.ObjectId.isValid(req.query.college)) {
                return res.status(400).json({
                    message: 'Invalid college ID'
                });
            }
            filter.college = req.query.college;
        }

        const fests = await Fest.find(filter)
            .populate('college', 'name collegeId')
            .sort({ startDate: 1 });

        return res.status(200).json({
            message: 'Fests fetched successfully',
            data: fests
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Lists fests manageable by the authenticated College Admin (all college fests)
 * or Coordinator (only actively assigned fests).
 */
const getManageableFests = async (req, res) => {
    try {
        if (req.user.role === 'collegeAdmin') {
            const admin = await getActiveCollegeAdmin(req.user.id);
            if (!admin || !admin.college) {
                return res.status(403).json({
                    message: 'College admin is not linked to a college'
                });
            }

            const fests = await Fest.find({ college: admin.college }).sort({ createdAt: -1 });
            return res.status(200).json({
                message: 'Fests fetched successfully',
                data: fests
            });
        }

        const coordinator = await User.findOne({
            _id: req.user.id,
            role: 'coordinator',
            isActive: true
        });

        if (!coordinator || !coordinator.college) {
            return res.status(403).json({
                message: 'Coordinator account is inactive or not linked to a college'
            });
        }

        const assignments = await CoordinatorAssignment.find({
            coordinator: coordinator._id,
            college: coordinator.college,
            assignmentType: 'fest',
            event: null,
            isActive: true
        }).populate('fest');

        const fests = assignments
            .map((a) => a.fest)
            .filter((fest) => fest && fest.college && fest.college.toString() === coordinator.college.toString());

        return res.status(200).json({
            message: 'Assigned fests fetched successfully',
            data: fests
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Fetches a single published fest by ID (public).
 */
const getFestById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        const fest = await Fest.findOne({ _id: id, status: 'published' })
            .populate('college', 'name collegeId');

        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        return res.status(200).json({
            message: 'Fest fetched successfully',
            data: fest
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Fetches any fest (including drafts) for its College Admin or an assigned fest Coordinator.
 */
const getManageableFestById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        const fest = await Fest.findById(id).populate('college', 'name collegeId');

        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        const allowed = await canManageFest(req.user.id, req.user.role, fest);
        if (!allowed) {
            return res.status(403).json({
                message: 'Access denied: you cannot manage this fest'
            });
        }

        return res.status(200).json({
            message: 'Fest fetched successfully',
            data: fest
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Updates fest details; allowed for the college's College Admin or an assigned fest Coordinator.
 */
const updateFest = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        const fest = await Fest.findById(id);

        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        const allowed = await canManageFest(req.user.id, req.user.role, fest);
        if (!allowed) {
            return res.status(403).json({
                message: 'Access denied: you cannot manage this fest'
            });
        }

        const { title, description, startDate, endDate, venue } = req.body || {};

        if (title !== undefined) {
            if (typeof title !== 'string' || !title.trim()) {
                return res.status(400).json({ message: 'Title cannot be empty' });
            }
            fest.title = title.trim();
        }
        if (description !== undefined) fest.description = description;
        if (venue !== undefined) fest.venue = venue;

        if (startDate !== undefined) {
            const parsedStart = new Date(startDate);
            if (Number.isNaN(parsedStart.getTime())) {
                return res.status(400).json({ message: 'Invalid startDate' });
            }
            fest.startDate = parsedStart;
        }

        if (endDate !== undefined) {
            const parsedEnd = new Date(endDate);
            if (Number.isNaN(parsedEnd.getTime())) {
                return res.status(400).json({ message: 'Invalid endDate' });
            }
            fest.endDate = parsedEnd;
        }

        if (fest.endDate < fest.startDate) {
            return res.status(400).json({
                message: 'endDate must be on or after startDate'
            });
        }

        const previousPublicId = fest.bannerPublicId;
        let uploadedBanner = null;
        if (req.file) {
            uploadedBanner = await uploadToCloudinary(req.file.buffer, 'evento/fests');
            fest.banner = uploadedBanner.url;
            fest.bannerPublicId = uploadedBanner.publicId;
        }

        await fest.save();

        if (uploadedBanner && previousPublicId && previousPublicId !== uploadedBanner.publicId) {
            try {
                await cloudinary.uploader.destroy(previousPublicId);
            } catch (cleanupErr) {
                console.error('Failed to remove previous fest banner from Cloudinary:', cleanupErr.message);
            }
        }

        return res.status(200).json({
            message: 'Fest updated successfully',
            data: fest
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Publishes or unpublishes a fest; allowed for the College Admin or an assigned fest Coordinator.
 */
const updateFestStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        if (!['draft', 'published'].includes(status)) {
            return res.status(400).json({
                message: 'Status must be "draft" or "published"'
            });
        }

        const fest = await Fest.findById(id);

        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        const allowed = await canManageFest(req.user.id, req.user.role, fest);
        if (!allowed) {
            return res.status(403).json({
                message: 'Access denied: you cannot manage this fest'
            });
        }

        fest.status = status;
        await fest.save();

        return res.status(200).json({
            message: `Fest ${status === 'published' ? 'published' : 'unpublished'} successfully`,
            data: fest
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Assigns one or more coordinators from the same college to a fest (College Admin only).
 */
const assignCoordinatorsToFest = async (req, res) => {
    try {
        const { id } = req.params;
        const { coordinatorIds, coordinatorId } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        const ids = Array.isArray(coordinatorIds)
            ? coordinatorIds
            : coordinatorId
                ? [coordinatorId]
                : [];

        if (ids.length === 0) {
            return res.status(400).json({
                message: 'Provide coordinatorIds (array) or coordinatorId'
            });
        }

        for (const cid of ids) {
            if (!mongoose.Types.ObjectId.isValid(cid)) {
                return res.status(400).json({
                    message: `Invalid coordinator ID: ${cid}`
                });
            }
        }

        const collegeAdmin = await getActiveCollegeAdmin(req.user.id);
        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: 'College admin is not linked to a college'
            });
        }

        const fest = await Fest.findById(id);
        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        if (fest.college.toString() !== collegeAdmin.college.toString()) {
            return res.status(403).json({
                message: 'Access denied: fest belongs to another college'
            });
        }

        const uniqueIds = [...new Set(ids.map(String))];
        const coordinators = await User.find({
            _id: { $in: uniqueIds },
            role: 'coordinator',
            college: collegeAdmin.college,
            isActive: true
        });

        if (coordinators.length !== uniqueIds.length) {
            return res.status(400).json({
                message: 'One or more coordinators are invalid, inactive, or belong to another college'
            });
        }

        const existingActive = await CoordinatorAssignment.find({
            fest: fest._id,
            coordinator: { $in: uniqueIds },
            assignmentType: 'fest',
            isActive: true
        });

        const alreadyAssignedSet = new Set(existingActive.map((a) => a.coordinator.toString()));
        const toCreate = uniqueIds
            .filter((cid) => !alreadyAssignedSet.has(cid))
            .map((cid) => ({
                coordinator: cid,
                college: collegeAdmin.college,
                assignmentType: 'fest',
                fest: fest._id,
                assignedBy: collegeAdmin._id,
                isActive: true
            }));

        if (toCreate.length === 0) {
            return res.status(409).json({
                message: 'Coordinator is already actively assigned to this fest'
            });
        }

        const createdAssignments = await CoordinatorAssignment.insertMany(toCreate);

        return res.status(200).json({
            message: 'Coordinators assigned to fest successfully',
            data: {
                newlyAssigned: createdAssignments,
                alreadyAssignedCount: alreadyAssignedSet.size
            }
        });
    } catch (err) {
        if (err && (err.code === 11000 || (Array.isArray(err.writeErrors) && err.writeErrors.some((e) => e.code === 11000)))) {
            return res.status(409).json({
                message: 'Coordinator is already actively assigned to this fest'
            });
        }
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Lists active coordinators assigned to a fest.
 */
const getFestCoordinators = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid fest ID'
            });
        }

        const fest = await Fest.findById(id);
        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        const allowed = await canManageFest(req.user.id, req.user.role, fest);
        if (!allowed) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        const assignments = await CoordinatorAssignment.find({
            fest: fest._id,
            assignmentType: 'fest',
            isActive: true
        }).populate('coordinator', 'name username role isActive');

        return res.status(200).json({
            message: 'Fest coordinators fetched successfully',
            data: assignments
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Deactivates a coordinator's fest assignment while preserving the historical record.
 */
const unassignCoordinatorFromFest = async (req, res) => {
    try {
        const { id, coordinatorId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(coordinatorId)) {
            return res.status(400).json({
                message: 'Invalid fest or coordinator ID'
            });
        }

        const collegeAdmin = await getActiveCollegeAdmin(req.user.id);
        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: 'College admin is not linked to a college'
            });
        }

        const fest = await Fest.findById(id);
        if (!fest) {
            return res.status(404).json({
                message: 'Fest not found'
            });
        }

        if (fest.college.toString() !== collegeAdmin.college.toString()) {
            return res.status(403).json({
                message: 'Access denied: fest belongs to another college'
            });
        }

        const assignment = await CoordinatorAssignment.findOneAndUpdate(
            {
                fest: id,
                coordinator: coordinatorId,
                college: collegeAdmin.college,
                assignmentType: 'fest',
                isActive: true
            },
            {
                isActive: false,
                unassignedAt: new Date()
            },
            { new: true }
        );

        if (!assignment) {
            return res.status(404).json({
                message: 'Active coordinator assignment not found'
            });
        }

        return res.status(200).json({
            message: 'Coordinator unassigned from fest',
            data: assignment
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

module.exports = {
    createFest,
    getPublishedFests,
    getManageableFests,
    getManageableFestById,
    getFestById,
    updateFest,
    updateFestStatus,
    assignCoordinatorsToFest,
    getFestCoordinators,
    unassignCoordinatorFromFest
};
