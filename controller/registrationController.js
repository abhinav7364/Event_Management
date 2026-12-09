const mongoose = require('mongoose');
const Registration = require('../models/registration');
const Event = require('../models/event');
const Fest = require('../models/fest');
const Team = require('../models/team');
const User = require('../models/user');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

const HOLD_DURATION_MS = 10 * 60 * 1000;

const buildActiveSeatFilter = (eventId, now) => ({
    event: eventId,
    $or: [
        { status: 'confirmed' },
        { status: 'pending', holdExpiresAt: { $gt: now } }
    ]
});

/**
 * Registers an active student (individually or via a team) for a published event,
 * enforcing eligibility, participation rules, duplicate prevention, capacity limits,
 * and a 10-minute temporary seat hold for paid/hold registrations.
 */
const createRegistration = async (req, res) => {
    try {
        const { eventId, event: eventField, teamId, registrationType: requestedType, holdOnly } = req.body || {};
        const targetEventId = eventId || eventField;

        if (!targetEventId) {
            return res.status(400).json({
                message: 'eventId is required'
            });
        }

        if (!mongoose.Types.ObjectId.isValid(targetEventId)) {
            return res.status(400).json({
                message: 'Invalid event ID'
            });
        }

        const student = await User.findOne({ _id: req.user.id, role: 'student', isActive: true });
        if (!student) {
            return res.status(403).json({
                message: 'Active student account required'
            });
        }

        const targetEvent = await Event.findOne({ _id: targetEventId, status: 'published' });
        if (!targetEvent) {
            return res.status(404).json({
                message: 'Published event not found'
            });
        }

        if (targetEvent.fest) {
            const festPublished = await Fest.exists({ _id: targetEvent.fest, status: 'published' });
            if (!festPublished) {
                return res.status(404).json({
                    message: 'Published event not found'
                });
            }
        }

        const now = new Date();
        if (targetEvent.registrationOpenDate && now < new Date(targetEvent.registrationOpenDate)) {
            return res.status(400).json({
                message: 'Registration has not opened yet for this event'
            });
        }
        if (targetEvent.registrationCloseDate && now > new Date(targetEvent.registrationCloseDate)) {
            return res.status(400).json({
                message: 'Registration has closed for this event'
            });
        }

        const registrationType = requestedType || (teamId ? 'team' : 'individual');
        if (!['individual', 'team'].includes(registrationType)) {
            return res.status(400).json({
                message: 'registrationType must be "individual" or "team"'
            });
        }

        if (targetEvent.participationType !== 'both' && targetEvent.participationType !== registrationType) {
            return res.status(400).json({
                message: `This event only allows ${targetEvent.participationType} registration`
            });
        }

        let participantIds = [student._id];
        let resolvedTeamId = null;

        if (registrationType === 'team') {
            if (!teamId || !mongoose.Types.ObjectId.isValid(teamId)) {
                return res.status(400).json({
                    message: 'Valid teamId is required for team registration'
                });
            }

            const team = await Team.findById(teamId);
            if (!team) {
                return res.status(404).json({
                    message: 'Team not found'
                });
            }

            if (String(team.event) !== String(targetEvent._id)) {
                return res.status(400).json({
                    message: 'Team does not belong to this event'
                });
            }

            if (String(team.leader) !== String(student._id)) {
                return res.status(403).json({
                    message: 'Only the team leader can submit team registration'
                });
            }

            const minSize = targetEvent.minTeamSize || 1;
            const maxSize = targetEvent.maxTeamSize || team.members.length;
            if (team.members.length < minSize || (targetEvent.maxTeamSize && team.members.length > maxSize)) {
                return res.status(400).json({
                    message: `Team must have between ${minSize} and ${maxSize} members`
                });
            }

            participantIds = team.members;
            resolvedTeamId = team._id;
        }

        // Expire any stale pending seat holds for this event before checking duplicates/capacity
        await Registration.updateMany(
            { event: targetEvent._id, status: 'pending', holdExpiresAt: { $lte: now } },
            { status: 'expired' }
        );

        const activeFilter = buildActiveSeatFilter(targetEvent._id, now);

        // Prevent duplicate student participation across confirmed and unexpired pending holds
        const duplicate = await Registration.exists({
            ...activeFilter,
            participants: { $in: participantIds }
        });

        if (duplicate) {
            return res.status(409).json({
                message: 'One or more participants are already registered or holding a seat for this event'
            });
        }

        // Enforce participant and team capacity limits across confirmed + active seat holds
        const activeRegistrations = await Registration.find(activeFilter).select('registrationType seatCount participants');

        const occupiedParticipants = activeRegistrations.reduce(
            (sum, r) => sum + (r.seatCount || (Array.isArray(r.participants) ? r.participants.length : 1)),
            0
        );
        const occupiedTeams = activeRegistrations.filter((r) => r.registrationType === 'team').length;

        if (targetEvent.maxParticipants !== null && targetEvent.maxParticipants !== undefined) {
            if (occupiedParticipants + participantIds.length > targetEvent.maxParticipants) {
                return res.status(409).json({
                    message: 'Event participant capacity has been reached'
                });
            }
        }

        if (registrationType === 'team' && targetEvent.maxTeams !== null && targetEvent.maxTeams !== undefined) {
            if (occupiedTeams + 1 > targetEvent.maxTeams) {
                return res.status(409).json({
                    message: 'Event team capacity has been reached'
                });
            }
        }

        const shouldHold = Boolean(targetEvent.isPaid || holdOnly);
        const status = shouldHold ? 'pending' : 'confirmed';
        const holdExpiresAt = shouldHold ? new Date(now.getTime() + HOLD_DURATION_MS) : null;

        const registration = await Registration.create({
            event: targetEvent._id,
            college: targetEvent.college,
            registrationType,
            registeredBy: student._id,
            participants: participantIds,
            team: resolvedTeamId,
            seatCount: participantIds.length,
            status,
            holdExpiresAt
        });

        return res.status(201).json({
            message: shouldHold
                ? 'Seat reserved for 10 minutes. Confirm registration before expiry.'
                : 'Registration confirmed',
            data: registration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Confirms an unexpired 10-minute temporary seat hold for the student who created it.
 */
const confirmRegistration = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid registration ID'
            });
        }

        const registration = await Registration.findById(id);
        if (!registration) {
            return res.status(404).json({
                message: 'Registration not found'
            });
        }

        if (String(registration.registeredBy) !== String(req.user.id)) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        if (registration.status === 'confirmed') {
            return res.status(400).json({
                message: 'Registration is already confirmed'
            });
        }

        if (registration.status !== 'pending') {
            return res.status(400).json({
                message: `Registration cannot be confirmed from status "${registration.status}"`
            });
        }

        if (registration.holdExpiresAt && new Date(registration.holdExpiresAt) <= new Date()) {
            registration.status = 'expired';
            await registration.save();
            return res.status(410).json({
                message: 'Seat hold has expired'
            });
        }

        registration.status = 'confirmed';
        registration.holdExpiresAt = null;
        await registration.save();

        return res.status(200).json({
            message: 'Registration confirmed',
            data: registration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Cancels a pending seat hold or confirmed registration, releasing its reserved capacity.
 */
const cancelRegistration = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid registration ID'
            });
        }

        const registration = await Registration.findById(id);
        if (!registration) {
            return res.status(404).json({
                message: 'Registration not found'
            });
        }

        if (String(registration.registeredBy) !== String(req.user.id)) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        if (registration.status === 'cancelled' || registration.status === 'expired') {
            return res.status(400).json({
                message: `Registration is already ${registration.status}`
            });
        }

        registration.status = 'cancelled';
        registration.holdExpiresAt = null;
        await registration.save();

        return res.status(200).json({
            message: 'Registration cancelled',
            data: registration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Returns the authenticated student's registration history.
 */
const getMyRegistrations = async (req, res) => {
    try {
        const registrations = await Registration.find({
            participants: req.user.id
        })
            .populate('event', 'title venue date time category participationType status')
            .populate('team', 'name intendedSize')
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: 'Registrations fetched successfully',
            data: registrations
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Fetches a single registration for a participating student, managing coordinator, or college's College Admin.
 */
const getRegistrationById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid registration ID'
            });
        }

        const registration = await Registration.findById(id)
            .populate('event', 'title venue date time category participationType college fest')
            .populate('participants', 'username email')
            .populate('team', 'name intendedSize members');

        if (!registration) {
            return res.status(404).json({
                message: 'Registration not found'
            });
        }

        let allowed = false;
        if (req.user.role === 'student') {
            allowed = registration.participants.some((p) => String(p._id) === String(req.user.id));
        } else if (req.user.role === 'collegeAdmin') {
            const admin = await User.findOne({ _id: req.user.id, role: 'collegeAdmin', isActive: true });
            allowed = Boolean(admin && admin.college && String(admin.college) === String(registration.college));
        } else if (req.user.role === 'coordinator' && registration.event) {
            const conditions = [{ event: registration.event._id, fest: null, assignmentType: 'event' }];
            if (registration.event.fest) {
                conditions.push({ fest: registration.event.fest, event: null, assignmentType: 'fest' });
            }
            allowed = Boolean(await CoordinatorAssignment.exists({
                coordinator: req.user.id,
                isActive: true,
                $or: conditions
            }));
        }

        if (!allowed) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        return res.status(200).json({
            message: 'Registration fetched successfully',
            data: registration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

module.exports = {
    createRegistration,
    confirmRegistration,
    cancelRegistration,
    getMyRegistrations,
    getRegistrationById
};
