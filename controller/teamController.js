const mongoose = require('mongoose');
const Team = require('../models/team');
const Registration = require('../models/registration');
const Event = require('../models/event');
const Fest = require('../models/fest');
const User = require('../models/user');
const CoordinatorAssignment = require('../models/coordinatorAssignment');

/**
 * Resolves and validates active student accounts for a team, always including the leader.
 */
const resolveTeamMembers = async (leaderId, { memberIds, memberEmails }) => {
    const requestedIds = Array.isArray(memberIds) ? memberIds.map(String) : [];
    for (const mid of requestedIds) {
        if (!mongoose.Types.ObjectId.isValid(mid)) {
            return { error: `Invalid member ID: ${mid}` };
        }
    }

    const emailList = Array.isArray(memberEmails)
        ? memberEmails.filter((e) => typeof e === 'string' && e.trim()).map((e) => e.trim().toLowerCase())
        : [];

    const emailUsers = emailList.length > 0
        ? await User.find({ email: { $in: emailList }, role: 'student', isActive: true }).select('_id email')
        : [];

    if (emailUsers.length !== new Set(emailList).size) {
        return { error: 'One or more member emails do not belong to active student accounts' };
    }

    const uniqueIds = [...new Set([String(leaderId), ...requestedIds, ...emailUsers.map((u) => String(u._id))])];
    const students = await User.find({
        _id: { $in: uniqueIds },
        role: 'student',
        isActive: true
    }).select('_id');

    if (students.length !== uniqueIds.length) {
        return { error: 'All team members must be active student accounts' };
    }

    return { members: uniqueIds };
};

/**
 * Creates a student team for a published team-enabled event.
 */
const createTeam = async (req, res) => {
    try {
        const { name, eventId, event: eventField, intendedSize, memberIds, memberEmails } = req.body || {};
        const targetEventId = eventId || eventField;

        if (!name || typeof name !== 'string' || !name.trim() || !targetEventId || intendedSize === undefined) {
            return res.status(400).json({
                message: 'Team name, eventId, and intendedSize are required'
            });
        }

        if (!mongoose.Types.ObjectId.isValid(targetEventId)) {
            return res.status(400).json({
                message: 'Invalid event ID'
            });
        }

        const size = Number(intendedSize);
        if (!Number.isInteger(size) || size < 1) {
            return res.status(400).json({
                message: 'intendedSize must be a positive integer'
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

        if (!['team', 'both'].includes(targetEvent.participationType)) {
            return res.status(400).json({
                message: 'This event does not support team participation'
            });
        }

        const minSize = targetEvent.minTeamSize || 1;
        const maxSize = targetEvent.maxTeamSize || size;
        if (size < minSize || (targetEvent.maxTeamSize && size > maxSize)) {
            return res.status(400).json({
                message: `intendedSize must be between ${minSize} and ${maxSize}`
            });
        }

        const { members, error } = await resolveTeamMembers(req.user.id, { memberIds, memberEmails });
        if (error) {
            return res.status(400).json({ message: error });
        }

        if (members.length > size) {
            return res.status(400).json({
                message: 'Number of team members cannot exceed intendedSize'
            });
        }

        const team = await Team.create({
            name: name.trim(),
            event: targetEvent._id,
            leader: req.user.id,
            intendedSize: size,
            members
        });

        return res.status(201).json({
            message: 'Team created successfully',
            data: team
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Fetches team details for a team member or an authorized coordinator/College Admin.
 */
const getTeamById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid team ID'
            });
        }

        const team = await Team.findById(id)
            .populate('leader', 'username email')
            .populate('members', 'username email')
            .populate('event', 'title date venue college fest');

        if (!team) {
            return res.status(404).json({
                message: 'Team not found'
            });
        }

        let allowed = false;
        if (req.user.role === 'student') {
            allowed = team.members.some((m) => String(m._id) === String(req.user.id));
        } else if (req.user.role === 'collegeAdmin') {
            const admin = await User.findOne({ _id: req.user.id, role: 'collegeAdmin', isActive: true });
            allowed = Boolean(admin && admin.college && team.event && team.event.college && String(admin.college) === String(team.event.college));
        } else if (req.user.role === 'coordinator' && team.event) {
            const conditions = [{ event: team.event._id, fest: null, assignmentType: 'event' }];
            if (team.event.fest) {
                conditions.push({ fest: team.event.fest, event: null, assignmentType: 'fest' });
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
            message: 'Team fetched successfully',
            data: team
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

/**
 * Allows the team leader to update team details or add/replace members until registration closes,
 * keeping any active Registration and Event capacity in sync.
 */
const updateTeam = async (req, res) => {
    let reservedEventId = null;
    let seatDelta = 0;

    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: 'Invalid team ID'
            });
        }

        const team = await Team.findById(id);
        if (!team) {
            return res.status(404).json({
                message: 'Team not found'
            });
        }

        if (String(team.leader) !== String(req.user.id)) {
            return res.status(403).json({
                message: 'Only the team leader can update the team'
            });
        }

        const targetEvent = await Event.findOne({ _id: team.event, status: 'published' });
        if (!targetEvent) {
            return res.status(404).json({
                message: 'Published event not found'
            });
        }

        const now = new Date();
        const { name, intendedSize, memberIds, memberEmails } = req.body || {};
        const isMembershipOrSizeChange =
            intendedSize !== undefined || memberIds !== undefined || memberEmails !== undefined;

        if (isMembershipOrSizeChange && targetEvent.registrationCloseDate && now > new Date(targetEvent.registrationCloseDate)) {
            return res.status(400).json({
                message: 'Team membership cannot be changed after event registration closes'
            });
        }

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: 'Team name cannot be empty' });
            }
            team.name = name.trim();
        }

        if (intendedSize !== undefined) {
            const size = Number(intendedSize);
            if (!Number.isInteger(size) || size < 1) {
                return res.status(400).json({ message: 'intendedSize must be a positive integer' });
            }
            const minSize = targetEvent.minTeamSize || 1;
            const maxSize = targetEvent.maxTeamSize || size;
            if (size < minSize || (targetEvent.maxTeamSize && size > maxSize)) {
                return res.status(400).json({ message: `intendedSize must be between ${minSize} and ${maxSize}` });
            }
            team.intendedSize = size;
        }

        if (memberIds !== undefined || memberEmails !== undefined) {
            const { members, error } = await resolveTeamMembers(req.user.id, { memberIds, memberEmails });
            if (error) {
                return res.status(400).json({ message: error });
            }
            team.members = members;
        }

        if (team.members.length > team.intendedSize) {
            return res.status(400).json({
                message: 'Number of team members cannot exceed intendedSize'
            });
        }

        let activeReg = await Registration.findOne({
            team: team._id,
            $or: [
                { status: 'confirmed' },
                { status: 'pending', holdExpiresAt: { $gt: now } }
            ]
        });

        if (activeReg && isMembershipOrSizeChange) {
            // Ensure no newly added member is already registered elsewhere for this event
            const duplicateOther = await Registration.exists({
                event: targetEvent._id,
                _id: { $ne: activeReg._id },
                $or: [
                    { status: 'confirmed' },
                    { status: 'pending', holdExpiresAt: { $gt: now } }
                ],
                participants: { $in: team.members }
            });
            if (duplicateOther) {
                return res.status(409).json({
                    message: 'One or more members are already registered for this event'
                });
            }

            const oldSeats = activeReg.seatCount || activeReg.participants.length;
            const newSeats = Math.max(team.intendedSize, team.members.length);
            seatDelta = newSeats - oldSeats;

            if (seatDelta > 0) {
                const capFilter = { _id: targetEvent._id, status: 'published' };
                if (targetEvent.maxParticipants !== null && targetEvent.maxParticipants !== undefined) {
                    capFilter.$expr = {
                        $lte: [{ $add: [{ $ifNull: ['$reservedParticipants', 0] }, seatDelta] }, targetEvent.maxParticipants]
                    };
                }
                const reserved = await Event.findOneAndUpdate(
                    capFilter,
                    { $inc: { reservedParticipants: seatDelta } },
                    { new: true }
                );
                if (!reserved) {
                    seatDelta = 0;
                    return res.status(409).json({
                        message: 'Event participant capacity has been reached'
                    });
                }
                reservedEventId = targetEvent._id;
            } else if (seatDelta < 0) {
                await Event.findByIdAndUpdate(targetEvent._id, {
                    $inc: { reservedParticipants: seatDelta }
                });
                reservedEventId = targetEvent._id;
            }

            await Registration.findByIdAndUpdate(activeReg._id, {
                participants: team.members,
                seatCount: newSeats
            });
        }

        await team.save();

        return res.status(200).json({
            message: 'Team updated successfully',
            data: team
        });
    } catch (err) {
        if (reservedEventId && seatDelta !== 0) {
            await Event.findByIdAndUpdate(reservedEventId, {
                $inc: { reservedParticipants: -seatDelta }
            }).catch(() => {});
        }
        if (err && err.code === 11000) {
            return res.status(409).json({
                message: 'One or more members are already registered for this event'
            });
        }
        console.error(err);
        return res.status(500).json({
            message: 'Something went wrong'
        });
    }
};

module.exports = { createTeam, getTeamById, updateTeam };
