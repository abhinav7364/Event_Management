const mongoose = require('mongoose');
const event = require('../models/event');
const User = require('../models/user');
const Fest = require('../models/fest');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

/**
 * Checks if a coordinator can manage a given event (creator, active event-level assignment, or active fest-level assignment).
 */
const canManageEvent = async (coordinatorId, targetEvent) => {
    if (targetEvent.coordinator && targetEvent.coordinator.toString() === coordinatorId.toString()) {
        return true;
    }

    const assignmentConditions = [
        { event: targetEvent._id, assignmentType: 'event' }
    ];

    if (targetEvent.fest) {
        assignmentConditions.push({ fest: targetEvent.fest, assignmentType: 'fest' });
    }

    const assigned = await CoordinatorAssignment.exists({
        coordinator: coordinatorId,
        isActive: true,
        $or: assignmentConditions
    });

    return Boolean(assigned);
};

/**
 * Creates a new event (standalone or linked to an assigned fest) owned by the authenticated coordinator.
 */
const createEvent = async (req, res) => {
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
            title: title.trim(),
            venue: venue.trim(),
            date: parsedDate,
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
 * Returns all events owned by or assigned (directly or via fest) to the authenticated coordinator.
 */
const getCoordinatorEvents = async (req, res) => {
    try {
        const coordinatorId = req.user.id;

        const assignments = await CoordinatorAssignment.find({
            coordinator: coordinatorId,
            isActive: true
        }).select('assignmentType fest event');

        const assignedFestIds = assignments
            .filter((a) => a.assignmentType === 'fest' && a.fest)
            .map((a) => a.fest);

        const assignedEventIds = assignments
            .filter((a) => a.assignmentType === 'event' && a.event)
            .map((a) => a.event);

        const events = await event.find({
            $or: [
                { coordinator: coordinatorId },
                ...(assignedEventIds.length > 0 ? [{ _id: { $in: assignedEventIds } }] : []),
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
