const crypto = require('crypto');
const mongoose = require('mongoose');
const Registration = require('../models/registration');
const Event = require('../models/event');
const Fest = require('../models/fest');
const User = require('../models/user');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

/**
 * Verifies whether an active College Admin of the event's college or an active Coordinator
 * with an active event-level or parent-fest-level assignment can manage the registration's event.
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

/**
 * Finds a registration by registrationCode, falling back to MongoDB _id for legacy unbackfilled records
 * and lazily assigning a unique registrationCode if missing.
 */
const findRegistrationByCodeOrLegacyId = async (rawParam, { includeDetails = false } = {}) => {
    const trimmed = String(rawParam || '').trim();
    if (!trimmed) return null;

    const buildQuery = (filter) => {
        const q = Registration.findOne(filter);
        if (includeDetails) {
            return q
                .populate('event', 'title venue date time category participationType college fest')
                .populate('participants', 'name username email')
                .populate('team', 'name intendedSize members');
        }
        return q.populate('event', 'title venue date time college fest');
    };

    let registration = await buildQuery({ registrationCode: trimmed.toUpperCase() });

    if (!registration && mongoose.Types.ObjectId.isValid(trimmed)) {
        registration = await buildQuery({ _id: trimmed });
        if (registration && !registration.registrationCode) {
            for (let i = 0; i < 10; i++) {
                const candidate = `EVT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
                try {
                    const updated = await Registration.findOneAndUpdate(
                        { _id: registration._id, $or: [{ registrationCode: { $exists: false } }, { registrationCode: null }] },
                        { registrationCode: candidate },
                        { new: true }
                    );
                    if (updated) {
                        registration.registrationCode = updated.registrationCode;
                    }
                    break;
                } catch (err) {
                    if (!err || err.code !== 11000) throw err;
                }
            }
        }
    }

    return registration;
};

/**
 * Retrieves registration details by unique registrationCode for authorized College Admins or Coordinators.
 */
const getRegistrationByCode = async (req, res) => {
    try {
        const code = String(req.params.code || '').trim();
        if (!code) {
            return res.status(400).json({ message: 'Registration code is required' });
        }

        const registration = await findRegistrationByCodeOrLegacyId(code, { includeDetails: true });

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
 * Checks in a confirmed registration by registrationCode using an atomic conditional update
 * to prevent duplicate check-ins under concurrent requests.
 */
const checkInByCode = async (req, res) => {
    try {
        const code = String(req.params.code || '').trim();
        if (!code) {
            return res.status(400).json({ message: 'Registration code is required' });
        }

        const registration = await findRegistrationByCodeOrLegacyId(code);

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

module.exports = { getRegistrationByCode, checkInByCode };
