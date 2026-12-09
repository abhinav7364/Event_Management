const crypto = require('crypto');
const mongoose = require('mongoose');
const Invitation = require('../models/invitation');
const Team = require('../models/team');
const Event = require('../models/event');
const Registration = require('../models/registration');
const User = require('../models/user');

const INVITATION_TTL_MS = 48 * 60 * 60 * 1000;

const hashInvitationToken = (token) =>
    crypto.createHash('sha256').update(token).digest('hex');

/**
 * Creates a 48-hour single-use invitation link for a team (team leader only).
 */
const createInvitation = async (req, res) => {
    try {
        const { teamId } = req.params;
        const { studentEmail, studentId } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(teamId)) {
            return res.status(400).json({ message: 'Invalid team ID' });
        }

        const team = await Team.findById(teamId);
        if (!team) {
            return res.status(404).json({ message: 'Team not found' });
        }

        if (String(team.leader) !== String(req.user.id)) {
            return res.status(403).json({ message: 'Only the team leader can create invitations' });
        }

        const targetEvent = await Event.findOne({ _id: team.event, status: 'published' });
        if (!targetEvent) {
            return res.status(404).json({ message: 'Published event not found' });
        }

        const now = new Date();
        if (targetEvent.registrationCloseDate && now > new Date(targetEvent.registrationCloseDate)) {
            return res.status(400).json({ message: 'Event registration has closed' });
        }

        const effectiveMax = targetEvent.maxTeamSize
            ? Math.min(team.intendedSize, targetEvent.maxTeamSize)
            : team.intendedSize;

        if (team.members.length >= effectiveMax) {
            return res.status(400).json({ message: 'Team is already at its maximum size' });
        }

        let invitedStudentId = null;

        if (studentId || studentEmail) {
            let student = null;
            if (studentId) {
                if (!mongoose.Types.ObjectId.isValid(studentId)) {
                    return res.status(400).json({ message: 'Invalid student ID' });
                }
                student = await User.findOne({ _id: studentId, role: 'student', isActive: true });
            } else {
                student = await User.findOne({
                    email: String(studentEmail).trim().toLowerCase(),
                    role: 'student',
                    isActive: true
                });
            }

            if (!student) {
                return res.status(404).json({ message: 'Active student account not found' });
            }

            if (team.members.some((m) => String(m) === String(student._id))) {
                return res.status(409).json({ message: 'Student is already a member of this team' });
            }

            const inAnotherTeam = await Team.exists({
                event: targetEvent._id,
                _id: { $ne: team._id },
                members: student._id
            });
            if (inAnotherTeam) {
                return res.status(409).json({ message: 'Student is already in another team for this event' });
            }

            const alreadyRegistered = await Registration.exists({
                event: targetEvent._id,
                $or: [
                    { status: 'confirmed' },
                    { status: 'pending', holdExpiresAt: { $gt: now } }
                ],
                participants: student._id
            });
            if (alreadyRegistered) {
                return res.status(409).json({ message: 'Student is already registered for this event' });
            }

            // Expire any stale pending invitation for this student before checking duplicates
            await Invitation.updateMany(
                { team: team._id, invitedStudent: student._id, status: 'pending', expiresAt: { $lte: now } },
                { status: 'expired' }
            );

            const existingInvite = await Invitation.exists({
                team: team._id,
                invitedStudent: student._id,
                status: 'pending',
                expiresAt: { $gt: now }
            });
            if (existingInvite) {
                return res.status(409).json({ message: 'An active invitation already exists for this student' });
            }

            invitedStudentId = student._id;
        }

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashInvitationToken(rawToken);
        const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

        const invitation = await Invitation.create({
            team: team._id,
            event: targetEvent._id,
            invitedBy: req.user.id,
            invitedStudent: invitedStudentId,
            tokenHash,
            status: 'pending',
            expiresAt
        });

        const baseUrl = process.env.FRONTEND_URL || process.env.ORIGIN || 'http://localhost:5173';
        const inviteLink = `${baseUrl.replace(/\/$/, '')}/teams/invitations/${rawToken}`;

        return res.status(201).json({
            message: 'Invitation created successfully',
            data: {
                id: invitation._id,
                team: invitation.team,
                event: invitation.event,
                invitedStudent: invitation.invitedStudent,
                status: invitation.status,
                expiresAt: invitation.expiresAt,
                inviteLink
            }
        });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'An active invitation already exists for this student' });
        }
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

/**
 * Accepts a pending, unexpired invitation for the authenticated active student,
 * updating Team.members and syncing any active Registration & Event capacity.
 */
const acceptInvitation = async (req, res) => {
    let reservedSeatDelta = 0;
    let reservedEventId = null;
    let claimedInvitationId = null;

    try {
        const { token } = req.params;
        if (!token || typeof token !== 'string' || !token.trim()) {
            return res.status(400).json({ message: 'Invitation token is required' });
        }

        const student = await User.findOne({ _id: req.user.id, role: 'student', isActive: true });
        if (!student) {
            return res.status(403).json({ message: 'Active student account required' });
        }

        const tokenHash = hashInvitationToken(token.trim());
        const invitation = await Invitation.findOne({ tokenHash });

        if (!invitation) {
            return res.status(404).json({ message: 'Invitation not found' });
        }

        if (invitation.status === 'revoked') {
            return res.status(400).json({ message: 'Invitation has been revoked' });
        }

        if (invitation.status === 'accepted') {
            return res.status(400).json({ message: 'Invitation has already been accepted' });
        }

        const now = new Date();
        if (invitation.status === 'expired' || new Date(invitation.expiresAt) <= now) {
            if (invitation.status === 'pending') {
                await Invitation.findByIdAndUpdate(invitation._id, { status: 'expired' });
            }
            return res.status(410).json({ message: 'Invitation has expired' });
        }

        if (invitation.invitedStudent && String(invitation.invitedStudent) !== String(student._id)) {
            return res.status(403).json({ message: 'This invitation was issued to another student' });
        }

        const team = await Team.findById(invitation.team);
        if (!team) {
            return res.status(404).json({ message: 'Team not found' });
        }

        const targetEvent = await Event.findOne({ _id: invitation.event, status: 'published' });
        if (!targetEvent) {
            return res.status(404).json({ message: 'Published event not found' });
        }

        if (targetEvent.registrationCloseDate && now > new Date(targetEvent.registrationCloseDate)) {
            return res.status(400).json({ message: 'Event registration has closed' });
        }

        if (team.members.some((m) => String(m) === String(student._id))) {
            return res.status(409).json({ message: 'You are already a member of this team' });
        }

        const inAnotherTeam = await Team.exists({
            event: targetEvent._id,
            _id: { $ne: team._id },
            members: student._id
        });
        if (inAnotherTeam) {
            return res.status(409).json({ message: 'You are already a member of another team for this event' });
        }

        const effectiveMax = targetEvent.maxTeamSize
            ? Math.min(team.intendedSize, targetEvent.maxTeamSize)
            : team.intendedSize;

        if (team.members.length >= effectiveMax) {
            return res.status(400).json({ message: 'Team has reached its maximum size' });
        }

        // Check for active registration on this team (and expire stale hold if needed)
        let activeReg = await Registration.findOne({
            team: team._id,
            status: { $in: ['pending', 'confirmed'] }
        });

        if (activeReg && activeReg.status === 'pending' && activeReg.holdExpiresAt && new Date(activeReg.holdExpiresAt) <= now) {
            const expiredHold = await Registration.findOneAndUpdate(
                { _id: activeReg._id, status: 'pending' },
                { status: 'expired', holdExpiresAt: null },
                { new: true }
            );
            if (expiredHold) {
                const seats = expiredHold.seatCount || expiredHold.participants.length || 1;
                await Event.findByIdAndUpdate(targetEvent._id, {
                    $inc: { reservedParticipants: -seats, reservedTeams: -1 }
                });
            }
            activeReg = null;
        }

        // Prevent student from joining if they already have an active registration in this event
        const duplicateReg = await Registration.exists({
            event: targetEvent._id,
            ...(activeReg ? { _id: { $ne: activeReg._id } } : {}),
            $or: [
                { status: 'confirmed' },
                { status: 'pending', holdExpiresAt: { $gt: now } }
            ],
            participants: student._id
        });
        if (duplicateReg) {
            return res.status(409).json({ message: 'You are already registered for this event' });
        }

        let newSeatCount = null;
        if (activeReg) {
            const oldSeats = activeReg.seatCount || activeReg.participants.length;
            newSeatCount = Math.max(team.intendedSize, team.members.length + 1);
            const delta = newSeatCount - oldSeats;

            if (delta > 0) {
                const capFilter = { _id: targetEvent._id, status: 'published' };
                if (targetEvent.maxParticipants !== null && targetEvent.maxParticipants !== undefined) {
                    capFilter.$expr = {
                        $lte: [{ $add: [{ $ifNull: ['$reservedParticipants', 0] }, delta] }, targetEvent.maxParticipants]
                    };
                }

                const reserved = await Event.findOneAndUpdate(
                    capFilter,
                    { $inc: { reservedParticipants: delta } },
                    { new: true }
                );
                if (!reserved) {
                    return res.status(409).json({ message: 'Event participant capacity has been reached' });
                }
                reservedSeatDelta = delta;
                reservedEventId = targetEvent._id;
            }
        }

        // Atomically claim the single-use invitation
        const claimedInvitation = await Invitation.findOneAndUpdate(
            { _id: invitation._id, status: 'pending', expiresAt: { $gt: now } },
            { status: 'accepted', acceptedBy: student._id, acceptedAt: now },
            { new: true }
        );

        if (!claimedInvitation) {
            if (reservedEventId && reservedSeatDelta > 0) {
                await Event.findByIdAndUpdate(reservedEventId, { $inc: { reservedParticipants: -reservedSeatDelta } });
            }
            return res.status(409).json({ message: 'Invitation has already been used or expired' });
        }
        claimedInvitationId = claimedInvitation._id;

        // Atomically add member to Team while enforcing effectiveMax
        const updatedTeam = await Team.findOneAndUpdate(
            {
                _id: team._id,
                members: { $ne: student._id },
                $expr: { $lt: [{ $size: '$members' }, effectiveMax] }
            },
            { $addToSet: { members: student._id } },
            { new: true }
        );

        if (!updatedTeam) {
            await Invitation.findByIdAndUpdate(claimedInvitationId, { status: 'pending', acceptedBy: null, acceptedAt: null });
            if (reservedEventId && reservedSeatDelta > 0) {
                await Event.findByIdAndUpdate(reservedEventId, { $inc: { reservedParticipants: -reservedSeatDelta } });
            }
            return res.status(409).json({ message: 'Unable to join team: team is full or membership changed' });
        }

        if (activeReg) {
            await Registration.findByIdAndUpdate(activeReg._id, {
                $addToSet: { participants: student._id },
                seatCount: newSeatCount
            });
        }

        return res.status(200).json({
            message: 'Invitation accepted successfully',
            data: {
                team: updatedTeam,
                invitationId: claimedInvitation._id
            }
        });
    } catch (err) {
        if (claimedInvitationId) {
            await Invitation.findByIdAndUpdate(claimedInvitationId, { status: 'pending', acceptedBy: null, acceptedAt: null }).catch(() => {});
        }
        if (reservedEventId && reservedSeatDelta > 0) {
            await Event.findByIdAndUpdate(reservedEventId, { $inc: { reservedParticipants: -reservedSeatDelta } }).catch(() => {});
        }
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'You are already registered for this event' });
        }
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

/**
 * Revokes a pending invitation (team leader only).
 */
const revokeInvitation = async (req, res) => {
    try {
        const { teamId, invitationId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(teamId) || !mongoose.Types.ObjectId.isValid(invitationId)) {
            return res.status(400).json({ message: 'Invalid team or invitation ID' });
        }

        const team = await Team.findById(teamId);
        if (!team) {
            return res.status(404).json({ message: 'Team not found' });
        }

        if (String(team.leader) !== String(req.user.id)) {
            return res.status(403).json({ message: 'Only the team leader can revoke invitations' });
        }

        const existing = await Invitation.findOne({ _id: invitationId, team: teamId });
        if (!existing) {
            return res.status(404).json({ message: 'Invitation not found' });
        }

        if (existing.status !== 'pending') {
            return res.status(400).json({ message: `Cannot revoke an invitation with status "${existing.status}"` });
        }

        const revoked = await Invitation.findOneAndUpdate(
            { _id: invitationId, team: teamId, status: 'pending' },
            { status: 'revoked', revokedAt: new Date() },
            { new: true }
        );

        return res.status(200).json({
            message: 'Invitation revoked successfully',
            data: revoked
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

/**
 * Lists all invitations for a team (team leader only).
 */
const getTeamInvitations = async (req, res) => {
    try {
        const { teamId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(teamId)) {
            return res.status(400).json({ message: 'Invalid team ID' });
        }

        const team = await Team.findById(teamId);
        if (!team) {
            return res.status(404).json({ message: 'Team not found' });
        }

        if (String(team.leader) !== String(req.user.id)) {
            return res.status(403).json({ message: 'Only the team leader can view team invitations' });
        }

        await Invitation.updateMany(
            { team: teamId, status: 'pending', expiresAt: { $lte: new Date() } },
            { status: 'expired' }
        );

        const invitations = await Invitation.find({ team: teamId })
            .populate('invitedStudent', 'username email')
            .populate('acceptedBy', 'username email')
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: 'Team invitations fetched successfully',
            data: invitations
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Something went wrong' });
    }
};

module.exports = {
    createInvitation,
    acceptInvitation,
    revokeInvitation,
    getTeamInvitations
};
