const mongoose = require('mongoose');
const event = require('../models/event');
const User = require('../models/user');
const Fest = require('../models/fest');
const College = require('../models/college');
const CoordinatorAssignment = require('../models/coordinatorAssignment');
const Registration = require('../models/registration');
const uploadToCloudinary = require('../utils/uploadToCloudinary');

const getActiveCollegeAdmin = (userId) =>
    User.findOne({ _id: userId, role: 'collegeAdmin', isActive: true });

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Validates optional event discovery/registration fields shared by createEvent and updateEvent.
 */
const parseOptionalEventFields = (body, current = {}) => {
    const updates = {};

    if (body.banner !== undefined) updates.banner = typeof body.banner === 'string' ? body.banner.trim() : '';
    if (body.category !== undefined) updates.category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'General';

    if (body.participationType !== undefined) {
        if (!['individual', 'team', 'both'].includes(body.participationType)) {
            return { error: 'participationType must be "individual", "team", or "both"' };
        }
        updates.participationType = body.participationType;
    }

    const openDate = body.registrationOpenDate !== undefined
        ? (body.registrationOpenDate ? new Date(body.registrationOpenDate) : null)
        : current.registrationOpenDate || null;
    if (openDate && Number.isNaN(openDate.getTime())) {
        return { error: 'Invalid registrationOpenDate' };
    }

    const closeDate = body.registrationCloseDate !== undefined
        ? (body.registrationCloseDate ? new Date(body.registrationCloseDate) : null)
        : current.registrationCloseDate || null;
    if (closeDate && Number.isNaN(closeDate.getTime())) {
        return { error: 'Invalid registrationCloseDate' };
    }

    if (openDate && closeDate && closeDate < openDate) {
        return { error: 'registrationCloseDate must be on or after registrationOpenDate' };
    }

    if (body.registrationOpenDate !== undefined) updates.registrationOpenDate = openDate;
    if (body.registrationCloseDate !== undefined) updates.registrationCloseDate = closeDate;

    const minSize = body.minTeamSize !== undefined ? Number(body.minTeamSize) : (current.minTeamSize ?? 1);
    const maxSize = body.maxTeamSize !== undefined ? Number(body.maxTeamSize) : (current.maxTeamSize ?? 1);
    if (!Number.isInteger(minSize) || minSize < 1 || !Number.isInteger(maxSize) || maxSize < minSize) {
        return { error: 'Invalid minTeamSize or maxTeamSize' };
    }
    if (body.minTeamSize !== undefined) updates.minTeamSize = minSize;
    if (body.maxTeamSize !== undefined) updates.maxTeamSize = maxSize;

    if (body.maxParticipants !== undefined) {
        if (body.maxParticipants === null || body.maxParticipants === '' || body.maxParticipants === 'null') {
            updates.maxParticipants = null;
        } else {
            const cap = Number(body.maxParticipants);
            if (!Number.isInteger(cap) || cap < 1) {
                return { error: 'maxParticipants must be a positive integer' };
            }
            updates.maxParticipants = cap;
        }
    }

    if (body.maxTeams !== undefined) {
        if (body.maxTeams === null || body.maxTeams === '' || body.maxTeams === 'null') {
            updates.maxTeams = null;
        } else {
            const teamCap = Number(body.maxTeams);
            if (!Number.isInteger(teamCap) || teamCap < 1) {
                return { error: 'maxTeams must be a positive integer' };
            }
            updates.maxTeams = teamCap;
        }
    }

    if (body.isPaid !== undefined) updates.isPaid = Boolean(body.isPaid);
    if (body.fee !== undefined) {
        const feeNum = Number(body.fee);
        if (Number.isNaN(feeNum) || feeNum < 0) {
            return { error: 'fee must be a non-negative number' };
        }
        updates.fee = feeNum;
    }

    return { updates };
};

/**
 * Checks if an active coordinator can manage a given event via a consistent, active event-level or fest-level assignment.
 */
const canManageEvent = async (coordinatorId, targetEvent) => {
    const coordinator = await User.findOne({
        _id: coordinatorId,
        role: 'coordinator',
        isActive: true
    });
    if (!coordinator || !coordinator.college || !targetEvent.college) return false;
    if (coordinator.college.toString() !== targetEvent.college.toString()) return false;

    const assignmentConditions = [
        { event: targetEvent._id, fest: null, assignmentType: 'event' }
    ];

    if (targetEvent.fest) {
        const festMatchesCollege = await Fest.exists({
            _id: targetEvent.fest,
            college: coordinator.college
        });
        if (festMatchesCollege) {
            assignmentConditions.push({ fest: targetEvent.fest, event: null, assignmentType: 'fest' });
        }
    }

    const assigned = await CoordinatorAssignment.exists({
        coordinator: coordinator._id,
        college: coordinator.college,
        isActive: true,
        $or: assignmentConditions
    });

    return Boolean(assigned);
};

/**
 * Creates a new event (standalone or linked to an assigned fest).
 * Standalone events automatically create an active event-level assignment for the creator.
 */
const createEvent = async (req, res) => {
    let createdEvent = null;

    try {
        const { title, venue, date, time, description, fest, festId } = req.body || {};
        const targetFestId = fest || festId || null;

        if (!title || typeof title !== 'string' || !title.trim() || !venue || typeof venue !== 'string' || !venue.trim() || !date) {
            return res.status(400).json({
                message: "Title, venue, and date are required"
            });
        }

        const parsedDate = new Date(date);
        if (Number.isNaN(parsedDate.getTime())) {
            return res.status(400).json({
                message: "Invalid event date"
            });
        }

        const { updates: optionalFields, error: optionalError } = parseOptionalEventFields(req.body || {});
        if (optionalError) {
            return res.status(400).json({
                message: optionalError
            });
        }

        const coordinatorId = req.user.id;
        const coordinator = await User.findOne({ _id: coordinatorId, role: 'coordinator', isActive: true });

        if (!coordinator) {
            return res.status(401).json({
                message: "Coordinator not found"
            });
        }

        if (!coordinator.college) {
            return res.status(403).json({
                message: "Coordinator is not linked to a college"
            });
        }

        if (targetFestId) {
            if (!mongoose.Types.ObjectId.isValid(targetFestId)) {
                return res.status(400).json({
                    message: "Invalid fest ID"
                });
            }

            const targetFest = await Fest.findById(targetFestId);
            if (!targetFest) {
                return res.status(404).json({
                    message: "Fest not found"
                });
            }

            if (targetFest.college.toString() !== coordinator.college.toString()) {
                return res.status(403).json({
                    message: "Access denied: fest belongs to another college"
                });
            }

            const isAssigned = await CoordinatorAssignment.exists({
                coordinator: coordinatorId,
                fest: targetFest._id,
                assignmentType: 'fest',
                isActive: true
            });

            if (!isAssigned) {
                return res.status(403).json({
                    message: "Access denied: you are not assigned to this fest"
                });
            }
        }

        let uploadedBanner = null;
        if (req.file) {
            uploadedBanner = await uploadToCloudinary(req.file.buffer, 'evento/events');
        }

        createdEvent = await event.create({
            title: title.trim(),
            venue: venue.trim(),
            date: parsedDate,
            time,
            description,
            ...optionalFields,
            ...(uploadedBanner ? { banner: uploadedBanner.url, bannerPublicId: uploadedBanner.publicId } : {}),
            fest: targetFestId,
            college: coordinator.college,
            coordinator: coordinatorId
        });

        // Standalone events grant creator access via a revocable event-level assignment
        if (!targetFestId) {
            await CoordinatorAssignment.create({
                coordinator: coordinatorId,
                college: coordinator.college,
                assignmentType: 'event',
                event: createdEvent._id,
                assignedBy: coordinatorId,
                isActive: true
            });
        }

        return res.status(201).json({
            message: "Event created",
            Event: createdEvent
        });
    }
    catch (error) {
        if (createdEvent) {
            await event.findByIdAndDelete(createdEvent._id).catch(() => { });
        }
        console.log("Event creation error:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Returns all events the authenticated coordinator is currently authorized to manage via active assignments.
 */
const getCoordinatorEvents = async (req, res) => {
    try {
        const coordinatorId = req.user.id;

        const coordinator = await User.findOne({
            _id: coordinatorId,
            role: 'coordinator',
            isActive: true
        });
        if (!coordinator || !coordinator.college) {
            return res.status(403).json({
                message: "Coordinator account is inactive or not linked to a college"
            });
        }

        const assignments = await CoordinatorAssignment.find({
            coordinator: coordinator._id,
            college: coordinator.college,
            isActive: true
        })
            .populate('fest', '_id college')
            .populate('event', '_id college');

        const assignedFestIds = assignments
            .filter((a) =>
                a.assignmentType === 'fest' &&
                a.fest &&
                !a.event &&
                a.fest.college &&
                a.fest.college.toString() === coordinator.college.toString()
            )
            .map((a) => a.fest._id);

        const assignedEventIds = assignments
            .filter((a) =>
                a.assignmentType === 'event' &&
                a.event &&
                !a.fest &&
                a.event.college &&
                a.event.college.toString() === coordinator.college.toString()
            )
            .map((a) => a.event._id);

        if (assignedFestIds.length === 0 && assignedEventIds.length === 0) {
            return res.status(200).json({
                message: "Events fetched successfully",
                events: []
            });
        }

        const orConditions = [];
        if (assignedEventIds.length > 0) {
            orConditions.push({ _id: { $in: assignedEventIds } });
        }
        if (assignedFestIds.length > 0) {
            orConditions.push({ fest: { $in: assignedFestIds } });
        }

        const events = await event.find({
            college: coordinator.college,
            $or: orConditions
        }).populate('fest', 'title status');

        return res.status(200).json({
            message: "Events fetched successfully",
            events
        });

    } catch (error) {
        console.log("Error fetching events:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Fetches a single event by ID, scoped to coordinators with an active assignment.
 */
const singleEvent = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const selectedEvent = await event.findById(id).populate('fest', 'title status');

        if (!selectedEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        const allowed = await canManageEvent(req.user.id, selectedEvent);
        if (!allowed) {
            return res.status(403).json({
                message: "Access denied"
            });
        }

        return res.status(200).json({
            message: "Event fetched successfully",
            event: selectedEvent
        });

    }
    catch (error) {
        console.log("Error fetching single event:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Updates an event managed by a coordinator with an active assignment.
 */
const updateEvent = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        const allowed = await canManageEvent(req.user.id, targetEvent);
        if (!allowed) {
            return res.status(403).json({
                message: "Access denied"
            });
        }

        const { title, venue, date, time, description } = req.body || {};

        if (title !== undefined) {
            if (typeof title !== 'string' || !title.trim()) {
                return res.status(400).json({ message: "Title cannot be empty" });
            }
            targetEvent.title = title.trim();
        }
        if (venue !== undefined) {
            if (typeof venue !== 'string' || !venue.trim()) {
                return res.status(400).json({ message: "Venue cannot be empty" });
            }
            targetEvent.venue = venue.trim();
        }
        if (date !== undefined) {
            const parsedDate = new Date(date);
            if (Number.isNaN(parsedDate.getTime())) {
                return res.status(400).json({ message: "Invalid event date" });
            }
            targetEvent.date = parsedDate;
        }
        const { updates: optionalFields, error: optionalError } = parseOptionalEventFields(req.body || {}, targetEvent);
        if (optionalError) {
            return res.status(400).json({ message: optionalError });
        }

        if (time !== undefined) targetEvent.time = time;
        if (description !== undefined) targetEvent.description = description;
        Object.assign(targetEvent, optionalFields);

        if (req.file) {
            const uploadedBanner = await uploadToCloudinary(req.file.buffer, 'evento/events');
            targetEvent.banner = uploadedBanner.url;
            targetEvent.bannerPublicId = uploadedBanner.publicId;
        }

        await targetEvent.save();

        return res.status(200).json({
            message: "Event updated successfully",
            event: targetEvent
        });
    } catch (error) {
        console.log("Error updating event:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Publishes or unpublishes an event (assigned coordinator), or unpublishes an event (College Admin of that college).
 */
const updateEventStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        if (!['draft', 'published'].includes(status)) {
            return res.status(400).json({
                message: 'Status must be "draft" or "published"'
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        let allowed = false;
        if (req.user.role === 'collegeAdmin') {
            if (status !== 'draft') {
                return res.status(403).json({
                    message: "College Admins can only unpublish events"
                });
            }
            const admin = await getActiveCollegeAdmin(req.user.id);
            allowed = Boolean(admin && admin.college && targetEvent.college && admin.college.toString() === targetEvent.college.toString());
        } else if (req.user.role === 'coordinator') {
            allowed = await canManageEvent(req.user.id, targetEvent);
        }

        if (!allowed) {
            return res.status(403).json({
                message: "Access denied"
            });
        }

        targetEvent.status = status;
        await targetEvent.save();

        return res.status(200).json({
            message: `Event ${status === 'published' ? 'published' : 'unpublished'} successfully`,
            event: targetEvent
        });
    } catch (error) {
        console.log("Error updating event status:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Lists all published events for public discovery with search and filter support.
 */
const getPublishedEvents = async (req, res) => {
    try {
        const { search, college, category, area, location, venue, date, participationType, isPaid } = req.query || {};

        const publishedFests = await Fest.find({ status: 'published' }).select('_id');
        const publishedFestIds = publishedFests.map((f) => f._id);

        const andConditions = [
            {
                $or: [
                    { fest: null },
                    { fest: { $in: publishedFestIds } }
                ]
            }
        ];

        const filter = {
            status: 'published',
            $and: andConditions
        };

        if (search && typeof search === 'string' && search.trim()) {
            const escapedSearch = escapeRegex(search.trim());
            const searchRegex = { $regex: escapedSearch, $options: 'i' };

            const [matchingFests, matchingColleges] = await Promise.all([
                Fest.find({ status: 'published', title: searchRegex }).select('_id'),
                College.find({ name: searchRegex }).select('_id')
            ]);

            andConditions.push({
                $or: [
                    { title: searchRegex },
                    { description: searchRegex },
                    { category: searchRegex },
                    { venue: searchRegex },
                    { fest: { $in: matchingFests.map((f) => f._id) } },
                    { college: { $in: matchingColleges.map((c) => c._id) } }
                ]
            });
        }

        if (college) {
            if (!mongoose.Types.ObjectId.isValid(college)) {
                return res.status(400).json({ message: "Invalid college ID" });
            }
            andConditions.push({ college });
        }

        if (category && typeof category === 'string' && category.trim()) {
            filter.category = { $regex: `^${escapeRegex(category.trim())}$`, $options: 'i' };
        }

        const areaQuery = area || location;
        if (areaQuery && typeof areaQuery === 'string' && areaQuery.trim()) {
            const areaRegex = { $regex: escapeRegex(areaQuery.trim()), $options: 'i' };
            const areaColleges = await College.find({ address: areaRegex }).select('_id');
            andConditions.push({
                college: { $in: areaColleges.map((c) => c._id) }
            });
        }

        if (venue && typeof venue === 'string' && venue.trim()) {
            filter.venue = { $regex: escapeRegex(venue.trim()), $options: 'i' };
        }

        if (date) {
            const parsedDate = new Date(date);
            if (Number.isNaN(parsedDate.getTime())) {
                return res.status(400).json({ message: "Invalid date filter" });
            }
            const startOfDay = new Date(parsedDate);
            startOfDay.setUTCHours(0, 0, 0, 0);
            const endOfDay = new Date(parsedDate);
            endOfDay.setUTCHours(23, 59, 59, 999);
            filter.date = { $gte: startOfDay, $lte: endOfDay };
        }

        if (participationType) {
            if (!['individual', 'team', 'both'].includes(participationType)) {
                return res.status(400).json({ message: "Invalid participationType filter" });
            }
            filter.participationType = participationType;
        }

        if (isPaid !== undefined) {
            if (!['true', 'false'].includes(String(isPaid))) {
                return res.status(400).json({ message: "Invalid isPaid filter" });
            }
            filter.isPaid = String(isPaid) === 'true';
        }

        const events = await event.find(filter)
            .populate('college', 'name collegeId address')
            .populate('fest', 'title status')
            .sort({ date: 1 });

        return res.status(200).json({
            message: "Published events fetched successfully",
            events
        });
    } catch (error) {
        console.error("Error fetching published events:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Fetches a single published event by ID for public discovery.
 */
const getPublishedEventById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const targetEvent = await event.findOne({ _id: id, status: 'published' })
            .populate('college', 'name collegeId')
            .populate('fest', 'title status');

        if (!targetEvent || (targetEvent.fest && targetEvent.fest.status !== 'published')) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        return res.status(200).json({
            message: "Event fetched successfully",
            event: targetEvent
        });
    } catch (error) {
        console.error("Error fetching published event:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Lists all events (draft and published) belonging to the authenticated College Admin's college.
 */
const getCollegeEvents = async (req, res) => {
    try {
        const collegeAdmin = await getActiveCollegeAdmin(req.user.id);
        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: "College admin is not linked to a college"
            });
        }

        const events = await event.find({ college: collegeAdmin.college })
            .populate('fest', 'title status')
            .populate('coordinator', 'name username')
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "College events fetched successfully",
            events
        });
    } catch (error) {
        console.error("Error fetching college events:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Lists published events belonging to a published fest.
 */
const getFestEvents = async (req, res) => {
    try {
        const { festId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(festId)) {
            return res.status(400).json({
                message: "Invalid fest ID"
            });
        }

        const isPublishedFest = await Fest.exists({ _id: festId, status: 'published' });
        if (!isPublishedFest) {
            return res.status(404).json({
                message: "Fest not found"
            });
        }

        const events = await event.find({
            fest: festId,
            status: 'published'
        });

        return res.status(200).json({
            message: "Fest events fetched successfully",
            events
        });
    } catch (error) {
        console.log("Error fetching fest events:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Assigns one or more active coordinators from the same college to an event (College Admin only).
 */
const assignCoordinatorsToEvent = async (req, res) => {
    try {
        const { id } = req.params;
        const { coordinatorIds, coordinatorId } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const ids = Array.isArray(coordinatorIds)
            ? coordinatorIds
            : coordinatorId
                ? [coordinatorId]
                : [];

        if (ids.length === 0) {
            return res.status(400).json({
                message: "Provide coordinatorIds (array) or coordinatorId"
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
                message: "College admin is not linked to a college"
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        if (!targetEvent.college || targetEvent.college.toString() !== collegeAdmin.college.toString()) {
            return res.status(403).json({
                message: "Access denied: event belongs to another college"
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
                message: "One or more coordinators are invalid, inactive, or belong to another college"
            });
        }

        const existingActive = await CoordinatorAssignment.find({
            event: targetEvent._id,
            coordinator: { $in: uniqueIds },
            assignmentType: 'event',
            isActive: true
        });

        const alreadyAssignedSet = new Set(existingActive.map((a) => a.coordinator.toString()));
        const toCreate = uniqueIds
            .filter((cid) => !alreadyAssignedSet.has(cid))
            .map((cid) => ({
                coordinator: cid,
                college: collegeAdmin.college,
                assignmentType: 'event',
                event: targetEvent._id,
                assignedBy: collegeAdmin._id,
                isActive: true
            }));

        if (toCreate.length === 0) {
            return res.status(409).json({
                message: "Coordinator is already actively assigned to this event"
            });
        }

        const createdAssignments = await CoordinatorAssignment.insertMany(toCreate);

        return res.status(200).json({
            message: "Coordinators assigned to event successfully",
            data: {
                newlyAssigned: createdAssignments,
                alreadyAssignedCount: alreadyAssignedSet.size
            }
        });
    } catch (error) {
        if (error && (error.code === 11000 || (Array.isArray(error.writeErrors) && error.writeErrors.some((e) => e.code === 11000)))) {
            return res.status(409).json({
                message: "Coordinator is already actively assigned to this event"
            });
        }
        console.error(error);
        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Lists active event-level coordinators assigned to an event.
 */
const getEventCoordinators = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        let allowed = false;
        if (req.user.role === 'collegeAdmin') {
            const admin = await getActiveCollegeAdmin(req.user.id);
            allowed = Boolean(admin && admin.college && targetEvent.college && admin.college.toString() === targetEvent.college.toString());
        } else if (req.user.role === 'coordinator') {
            allowed = await canManageEvent(req.user.id, targetEvent);
        }

        if (!allowed) {
            return res.status(403).json({
                message: "Access denied"
            });
        }

        const assignments = await CoordinatorAssignment.find({
            event: targetEvent._id,
            assignmentType: 'event',
            isActive: true
        }).populate('coordinator', 'name username role isActive');

        return res.status(200).json({
            message: "Event coordinators fetched successfully",
            data: assignments
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Deactivates a coordinator's event-level assignment while preserving assignment history (College Admin only).
 */
const unassignCoordinatorFromEvent = async (req, res) => {
    try {
        const { id, coordinatorId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(coordinatorId)) {
            return res.status(400).json({
                message: "Invalid event or coordinator ID"
            });
        }

        const collegeAdmin = await getActiveCollegeAdmin(req.user.id);
        if (!collegeAdmin || !collegeAdmin.college) {
            return res.status(403).json({
                message: "College admin is not linked to a college"
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        if (!targetEvent.college || targetEvent.college.toString() !== collegeAdmin.college.toString()) {
            return res.status(403).json({
                message: "Access denied: event belongs to another college"
            });
        }

        const assignment = await CoordinatorAssignment.findOneAndUpdate(
            {
                event: id,
                coordinator: coordinatorId,
                college: collegeAdmin.college,
                assignmentType: 'event',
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
                message: "Active coordinator assignment not found"
            });
        }

        return res.status(200).json({
            message: "Coordinator unassigned from event",
            data: assignment
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Lists confirmed individual and team registrations for an event (assigned coordinator or College Admin).
 */
const getEventRegistrations = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid event ID"
            });
        }

        const targetEvent = await event.findById(id);
        if (!targetEvent) {
            return res.status(404).json({
                message: "Event not found"
            });
        }

        let allowed = false;
        if (req.user.role === 'collegeAdmin') {
            const admin = await getActiveCollegeAdmin(req.user.id);
            allowed = Boolean(admin && admin.college && targetEvent.college && admin.college.toString() === targetEvent.college.toString());
        } else if (req.user.role === 'coordinator') {
            allowed = await canManageEvent(req.user.id, targetEvent);
        }

        if (!allowed) {
            return res.status(403).json({
                message: "Access denied"
            });
        }

        const registrations = await Registration.find({
            event: targetEvent._id,
            status: 'confirmed'
        })
            .populate('registeredBy', 'username email')
            .populate('participants', 'username email')
            .populate('team', 'name intendedSize members')
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Event registrations fetched successfully",
            data: registrations
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

module.exports = {
    createEvent,
    getCoordinatorEvents,
    singleEvent,
    updateEvent,
    updateEventStatus,
    getFestEvents,
    getPublishedEvents,
    getPublishedEventById,
    getCollegeEvents,
    assignCoordinatorsToEvent,
    getEventCoordinators,
    unassignCoordinatorFromEvent,
    getEventRegistrations
};
