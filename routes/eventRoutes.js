const express = require('express')
const {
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
} = require('../controller/eventController')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')
const upload = require('../middleware/uploadMiddleware')

const router = express.Router()

// Public event discovery
router.get('/', getPublishedEvents)
router.get('/fest/:festId', getFestEvents)

// College Admin event supervision
router.get('/college', verifytoken, authorizeRoles('collegeAdmin'), getCollegeEvents)

// Coordinator event management endpoints (authenticated + role-protected)
router.post('/coordinator/events/add', verifytoken, authorizeRoles('coordinator'), upload.single('banner'), createEvent)
router.get('/coordinator/events', verifytoken, authorizeRoles('coordinator'), getCoordinatorEvents)
router.get('/coordinator/events/:id', verifytoken, authorizeRoles('coordinator'), singleEvent)
router.put('/coordinator/events/:id', verifytoken, authorizeRoles('coordinator'), upload.single('banner'), updateEvent)
router.patch('/coordinator/events/:id/status', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), updateEventStatus)
router.patch('/:id/status', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), updateEventStatus)

// Event-level coordinator assignment management
router.post('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin'), assignCoordinatorsToEvent)
router.get('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), getEventCoordinators)
router.delete('/:id/coordinators/:coordinatorId', verifytoken, authorizeRoles('collegeAdmin'), unassignCoordinatorFromEvent)
router.get('/:id/registrations', verifytoken, authorizeRoles('coordinator', 'collegeAdmin'), getEventRegistrations)

// Public single published event details (kept last so /:id does not shadow static routes)
router.get('/:id', getPublishedEventById)

module.exports = router