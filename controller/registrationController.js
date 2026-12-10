const crypto = require('crypto');
const mongoose = require('mongoose');
const Registration = require('../models/registration');
const Event = require('../models/event');
const Fest = require('../models/fest');
const Team = require('../models/team');
const User = require('../models/user');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

const HOLD_DURATION_MS = 10 * 60 * 1000;

/**
 * Generates a unique uppercase registration code (e.g. EVT-A1B2C3D4) for QR/manual check-in.
 */
const generateUniqueRegistrationCode = async (session) => {
    for (let i = 0; i < 10; i++) {
        const candidate = `EVT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const exists = await Registration.exists({ registrationCode: candidate }).session(session);
        if (!exists) return candidate;
    }
    return `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
};

/**
 * Verifies whether an active College Admin or actively assigned Coordinator can manage a registration's event.
 */
const canManageRegistrationEvent = async (user, registration) => {
    const targetEvent = registration.event && registration.event._id
        ? registration.event
        : await Event.findById(registration.event);

    if (!targetEvent || !targetEvent.college) return false;

    if (user.role === 'collegeAdmin') {
        const admin = await User.findOne({ _id: user.id, role: 'collegeAdmin', isActive: true });
        return Boolean(admin && admin.college && String(admin.college) === String(targetEvent.college));
    }

    if (user.role === 'coordinator') {
        const coordinator = await User.findOne({ _id: user.id, role: 'coordinator', isActive: true });
        if (!coordinator || !coordinator.college || String(coordinator.college) !== String(targetEvent.college)) {
            return false;
        }

        const conditions = [{ event: targetEvent._id, fest: null, assignmentType: 'event' }];
        if (targetEvent.fest) {
            const festMatchesCollege = await Fest.exists({ _id: targetEvent.fest, college: coordinator.college });
            if (festMatchesCollege) {
                conditions.push({ fest: targetEvent.fest, event: null, assignmentType: 'fest' });
            }
        }

        return Boolean(await CoordinatorAssignment.exists({
            coordinator: coordinator._id,
            college: coordinator.college,
            isActive: true,
            $or: conditions
        }));
    }

    return false;
};

const buildActiveSeatFilter = (eventId, now) => ({
    event: eventId,
    $or: [
        { status: 'confirmed' },
        { status: 'pending', holdExpiresAt: { $gt: now } }
    ]
});

/**
 * Atomically expires stale pending holds for an event and releases their reserved capacity.
 */
const releaseExpiredHolds = async (eventId, now, session) => {
    const expiredHolds = await Registration.find({
        event: eventId,
        status: 'pending',
        holdExpiresAt: { $lte: now }
    })
        .select('_id registrationType seatCount participants')
        .session(session);

    for (const hold of expiredHolds) {
        const transitioned = await Registration.findOneAndUpdate(
            { _id: hold._id, status: 'pending' },
            { status: 'expired', holdExpiresAt: null },
            { new: true, session }
        );

        if (transitioned) {
            const seats = hold.seatCount || (Array.isArray(hold.participants) ? hold.participants.length : 1);
            const teams = hold.registrationType === 'team' ? 1 : 0;
            await Event.findByIdAndUpdate(
                eventId,
                { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
                { session }
            );
        }
    }
};

/**
 * Registers an active student (individually or via a team) for a published event inside a MongoDB transaction,
 * enforcing eligibility, participation rules, duplicate prevention, atomic capacity reservation,
 * and a 10-minute temporary seat hold for paid events.
 */
const createRegistration = async (req, res) => {
    const { eventId, event: eventField, teamId, registrationType: requestedType } = req.body || {};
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

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const student = await User.findOne({ _id: req.user.id, role: 'student', isActive: true }).session(session);
        if (!student) {
            await session.abortTransaction();
            return res.status(403).json({
                message: 'Active student account required'
            });
        }

        const targetEvent = await Event.findOne({ _id: targetEventId, status: 'published' }).session(session);
        if (!targetEvent) {
            await session.abortTransaction();
            return res.status(404).json({
                message: 'Published event not found'
            });
        }

        if (targetEvent.fest) {
            const festPublished = await Fest.exists({ _id: targetEvent.fest, status: 'published' }).session(session);
            if (!festPublished) {
                await session.abortTransaction();
                return res.status(404).json({
                    message: 'Published event not found'
                });
            }
        }

        const now = new Date();
        if (targetEvent.registrationOpenDate && now < new Date(targetEvent.registrationOpenDate)) {
            await session.abortTransaction();
            return res.status(400).json({
                message: 'Registration has not opened yet for this event'
            });
        }
        if (targetEvent.registrationCloseDate && now > new Date(targetEvent.registrationCloseDate)) {
            await session.abortTransaction();
            return res.status(400).json({
                message: 'Registration has closed for this event'
            });
        }

        const registrationType = requestedType || (teamId ? 'team' : 'individual');
        if (!['individual', 'team'].includes(registrationType)) {
            await session.abortTransaction();
            return res.status(400).json({
                message: 'registrationType must be "individual" or "team"'
            });
        }

        if (targetEvent.participationType !== 'both' && targetEvent.participationType !== registrationType) {
            await session.abortTransaction();
            return res.status(400).json({
                message: `This event only allows ${targetEvent.participationType} registration`
            });
        }

        let participantIds = [student._id];
        let resolvedTeamId = null;
        let seatCount = 1;

        if (registrationType === 'team') {
            if (!teamId || !mongoose.Types.ObjectId.isValid(teamId)) {
                await session.abortTransaction();
                return res.status(400).json({
                    message: 'Valid teamId is required for team registration'
                });
            }

            const team = await Team.findById(teamId).session(session);
            if (!team) {
                await session.abortTransaction();
                return res.status(404).json({
                    message: 'Team not found'
                });
            }

            if (String(team.event) !== String(targetEvent._id)) {
                await session.abortTransaction();
                return res.status(400).json({
                    message: 'Team does not belong to this event'
                });
            }

            if (String(team.leader) !== String(student._id)) {
                await session.abortTransaction();
                return res.status(403).json({
                    message: 'Only the team leader can submit team registration'
                });
            }

            // Phase 1 rule: validate intendedSize against event bounds without requiring all members upfront
            const minSize = targetEvent.minTeamSize || 1;
            const maxSize = targetEvent.maxTeamSize || team.intendedSize;
            if (team.intendedSize < minSize || (targetEvent.maxTeamSize && team.intendedSize > maxSize)) {
                await session.abortTransaction();
                return res.status(400).json({
                    message: `Team intendedSize must be between ${minSize} and ${maxSize}`
                });
            }

            if (team.members.length > team.intendedSize) {
                await session.abortTransaction();
                return res.status(400).json({
                    message: 'Team members cannot exceed intendedSize'
                });
            }

            // Acquire a write lock and verify version (__v) so concurrent membership edits cannot race
            const lockedTeam = await Team.findOneAndUpdate(
                { _id: team._id, ...(team.__v !== undefined ? { __v: team.__v } : {}) },
                { $inc: { __v: 1 } },
                { new: true, session }
            );
            if (!lockedTeam) {
                await session.abortTransaction();
                return res.status(409).json({
                    message: 'Team membership changed concurrently. Please retry.'
                });
            }

            participantIds = lockedTeam.members;
            resolvedTeamId = lockedTeam._id;
            seatCount = lockedTeam.intendedSize;
        }

        await releaseExpiredHolds(targetEvent._id, now, session);

        const activeFilter = buildActiveSeatFilter(targetEvent._id, now);

        const duplicate = await Registration.exists({
            ...activeFilter,
            participants: { $in: participantIds }
        }).session(session);

        if (duplicate) {
            await session.abortTransaction();
            return res.status(409).json({
                message: 'One or more participants are already registered or holding a seat for this event'
            });
        }

        const seatDelta = seatCount;
        const teamDelta = registrationType === 'team' ? 1 : 0;

        const capacityFilter = { _id: targetEvent._id, status: 'published' };
        const exprConditions = [];

        if (targetEvent.maxParticipants !== null && targetEvent.maxParticipants !== undefined) {
            exprConditions.push({
                $lte: [{ $add: [{ $ifNull: ['$reservedParticipants', 0] }, seatDelta] }, targetEvent.maxParticipants]
            });
        }
        if (teamDelta > 0 && targetEvent.maxTeams !== null && targetEvent.maxTeams !== undefined) {
            exprConditions.push({
                $lte: [{ $add: [{ $ifNull: ['$reservedTeams', 0] }, teamDelta] }, targetEvent.maxTeams]
            });
        }
        if (exprConditions.length === 1) {
            capacityFilter.$expr = exprConditions[0];
        } else if (exprConditions.length > 1) {
            capacityFilter.$expr = { $and: exprConditions };
        }

        const reservedEvent = await Event.findOneAndUpdate(
            capacityFilter,
            { $inc: { reservedParticipants: seatDelta, reservedTeams: teamDelta } },
            { new: true, session }
        );

        if (!reservedEvent) {
            await session.abortTransaction();
            return res.status(409).json({
                message: 'Event capacity has been reached'
            });
        }

        const shouldHold = Boolean(targetEvent.isPaid);
        const status = shouldHold ? 'pending' : 'confirmed';
        const holdExpiresAt = shouldHold ? new Date(now.getTime() + HOLD_DURATION_MS) : null;
        const registrationCode = await generateUniqueRegistrationCode(session);

        const [registration] = await Registration.create([{
            event: targetEvent._id,
            college: targetEvent.college,
            registrationType,
            registeredBy: student._id,
            participants: participantIds,
            team: resolvedTeamId,
            seatCount,
            status,
            holdExpiresAt,
            registrationCode
        }], { session });

        await session.commitTransaction();

        return res.status(201).json({
            message: shouldHold
                ? 'Seat reserved for 10 minutes. Complete payment before expiry.'
                : 'Registration confirmed',
            data: registration
        });
    } catch (err) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }

        if (err && err.code === 11000) {
            return res.status(409).json({
                message: 'One or more participants are already registered or holding a seat for this event'
            });
        }

        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    } finally {
        await session.endSession();
    }
};

/**
 * Confirms an unexpired pending registration (blocked for paid events until payment verification is implemented).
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

        const targetEvent = await Event.findById(registration.event);
        if (targetEvent && targetEvent.isPaid) {
            return res.status(403).json({
                message: 'Payment verification is required before confirming a paid event registration'
            });
        }

        if (registration.holdExpiresAt && new Date(registration.holdExpiresAt) <= new Date()) {
            const transitioned = await Registration.findOneAndUpdate(
                { _id: registration._id, status: 'pending' },
                { status: 'expired', holdExpiresAt: null },
                { new: true }
            );
            if (transitioned) {
                const seats = registration.seatCount || (Array.isArray(registration.participants) ? registration.participants.length : 1);
                const teams = registration.registrationType === 'team' ? 1 : 0;
                await Event.findByIdAndUpdate(registration.event, {
                    $inc: { reservedParticipants: -seats, reservedTeams: -teams }
                });
            }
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
 * Cancels a pending seat hold or confirmed registration inside a MongoDB transaction,
 * atomically releasing its reserved Event capacity.
 */
const cancelRegistration = async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            message: 'Invalid registration ID'
        });
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const existing = await Registration.findById(id).session(session);
        if (!existing) {
            await session.abortTransaction();
            return res.status(404).json({
                message: 'Registration not found'
            });
        }

        if (String(existing.registeredBy) !== String(req.user.id)) {
            await session.abortTransaction();
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        const cancelled = await Registration.findOneAndUpdate(
            { _id: id, registeredBy: req.user.id, status: { $in: ['pending', 'confirmed'] } },
            { status: 'cancelled', holdExpiresAt: null },
            { new: true, session }
        );

        if (!cancelled) {
            await session.abortTransaction();
            const latest = await Registration.findById(id);
            return res.status(400).json({
                message: `Registration is already ${latest ? latest.status : existing.status}`
            });
        }

        const seats = cancelled.seatCount || (Array.isArray(cancelled.participants) ? cancelled.participants.length : 1);
        const teams = cancelled.registrationType === 'team' ? 1 : 0;

        const updatedEvent = await Event.findByIdAndUpdate(
            cancelled.event,
            { $inc: { reservedParticipants: -seats, reservedTeams: -teams } },
            { new: true, session }
        );

        if (!updatedEvent) {
            await session.abortTransaction();
            return res.status(500).json({
                message: 'Associated event not found while releasing capacity'
            });
        }

        await session.commitTransaction();

        return res.status(200).json({
            message: 'Registration cancelled',
            data: cancelled
        });
    } catch (err) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    } finally {
        await session.endSession();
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

/**
 * Looks up registration details by unique registration code for authorized College Admins or Coordinators.
 */
const getRegistrationByCode = async (req, res) => {
    try {
        const code = String(req.params.code || '').trim().toUpperCase();
        if (!code) {
            return res.status(400).json({ message: 'Registration code is required' });
        }

        const registration = await Registration.findOne({ registrationCode: code })
            .populate('event', 'title venue date time category participationType college fest')
            .populate('participants', 'name username email')
            .populate('team', 'name intendedSize members');

        if (!registration) {
            return res.status(404).json({ message: 'Registration not found for this code' });
        }

        const allowed = await canManageRegistrationEvent(req.user, registration);
        if (!allowed) {
            return res.status(403).json({ message: 'Access denied' });
        }

        return res.status(200).json({
            message: 'Registration fetched successfully',
            data: registration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

/**
 * Checks in a confirmed registration (individual or whole team) by registration code,
 * preventing duplicate or unauthorized check-ins.
 */
const checkInByCode = async (req, res) => {
    try {
        const code = String(req.params.code || '').trim().toUpperCase();
        if (!code) {
            return res.status(400).json({ message: 'Registration code is required' });
        }

        const registration = await Registration.findOne({ registrationCode: code })
            .populate('event', 'title venue date time college fest');

        if (!registration) {
            return res.status(404).json({ message: 'Registration not found for this code' });
        }

        const allowed = await canManageRegistrationEvent(req.user, registration);
        if (!allowed) {
            return res.status(403).json({ message: 'Access denied: you are not authorized to check in for this event' });
        }

        if (registration.status !== 'confirmed') {
            return res.status(400).json({
                message: `Only confirmed registrations can be checked in (current status: "${registration.status}")`
            });
        }

        if (registration.checkedIn) {
            return res.status(409).json({
                message: 'Registration is already checked in',
                data: {
                    registrationCode: registration.registrationCode,
                    checkedInAt: registration.checkedInAt
                }
            });
        }

        const checkedInRegistration = await Registration.findOneAndUpdate(
            { _id: registration._id, status: 'confirmed', checkedIn: false },
            { checkedIn: true, checkedInAt: new Date() },
            { new: true }
        )
            .populate('event', 'title venue date time')
            .populate('participants', 'name username email')
            .populate('team', 'name intendedSize');

        if (!checkedInRegistration) {
            return res.status(409).json({
                message: 'Registration is already checked in or no longer confirmed'
            });
        }

        return res.status(200).json({
            message: 'Check-in successful',
            data: checkedInRegistration
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

module.exports = {
    createRegistration,
    confirmRegistration,
    cancelRegistration,
    getMyRegistrations,
    getRegistrationById,
    getRegistrationByCode,
    checkInByCode
};
