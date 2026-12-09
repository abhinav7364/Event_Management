const mongoose = require('mongoose');
const event = require('../models/event');
const User = require('../models/user');
const Fest = require('../models/fest');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

/**
 * Checks if a coordinator can manage a given event (either as its creator or as an assigned fest coordinator).
 */
const canManageEvent = async (coordinatorId, targetEvent) => {
    if (targetEvent.coordinator && targetEvent.coordinator.toString() === coordinatorId.toString()) {
        return true;
    }

    if (targetEvent.fest) {
        const assigned = await CoordinatorAssignment.exists({
            coordinator: coordinatorId,
            fest: targetEvent.fest,
            assignmentType: 'fest',
            isActive: true
        });
        return Boolean(assigned);
    }

    return false;
};

/**
 * Creates a new event (standalone or linked to an assigned fest) owned by the authenticated coordinator.
 */
const createEvent = async (req, res) => {
    try {
        const { title, venue, date, time, description, fest, festId } = req.body || {};
        const targetFestId = fest || festId || null;

        if (!title || !venue || !date) {
            return res.status(400).json({
                message: "Title, venue, and date are required"
            });
        }

        const coordinatorId = req.user.id;
        const coordinator = await User.findOne({ _id: coordinatorId, role: 'coordinator', isActive: true });

        if (!coordinator) {
            return res.status(401).json({
                message: "Coordinator not found"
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

            if (coordinator.college && targetFest.college.toString() !== coordinator.college.toString()) {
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

        const newEvent = await event.create({
            title,
            venue,
            date,
            time,
            description,
            fest: targetFestId,
            college: coordinator.college,
            coordinator: coordinatorId
        });

        return res.status(201).json({
            message: "Event created",
            Event: newEvent
        });
    }
    catch (error) {
        console.log("Event creation error:", error);

        return res.status(500).json({
            message: "Something went wrong"
        });
    }
};

/**
 * Returns all events belonging to the authenticated coordinator or their assigned fests.
 */
const getCoordinatorEvents = async (req, res) => {
    try {
        const coordinatorId = req.user.id;

        const festAssignments = await CoordinatorAssignment.find({
            coordinator: coordinatorId,
            assignmentType: 'fest',
            isActive: true
        }).select('fest');

        const assignedFestIds = festAssignments.map((a) => a.fest).filter(Boolean);

        const events = await event.find({
            $or: [
                { coordinator: coordinatorId },
                ...(assignedFestIds.length > 0 ? [{ fest: { $in: assignedFestIds } }] : [])
            ]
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
 * Fetches a single event by ID, scoped to the authenticated coordinator or assigned fest coordinator.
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
 * Updates an event managed by the authenticated coordinator or assigned fest coordinator.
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

        if (title !== undefined) targetEvent.title = title;
        if (venue !== undefined) targetEvent.venue = venue;
        if (date !== undefined) targetEvent.date = date;
        if (time !== undefined) targetEvent.time = time;
        if (description !== undefined) targetEvent.description = description;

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
 * Publishes or unpublishes an event managed by the authenticated coordinator or assigned fest coordinator.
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

        const allowed = await canManageEvent(req.user.id, targetEvent);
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
 * Lists published events belonging to a specific fest.
 */
const getFestEvents = async (req, res) => {
    try {
        const { festId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(festId)) {
            return res.status(400).json({
                message: "Invalid fest ID"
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

module.exports = {
    createEvent,
    getCoordinatorEvents,
    singleEvent,
    updateEvent,
    updateEventStatus,
    getFestEvents
};
