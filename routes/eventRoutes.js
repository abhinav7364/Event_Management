const express = require('express')
const {
    createEvent,
    getCoordinatorEvents,
    singleEvent,
    updateEvent,
    updateEventStatus,
    getFestEvents,
    assignCoordinatorsToEvent,
    getEventCoordinators,
    unassignCoordinatorFromEvent
} = require('../controller/eventController')
const verifytoken = require('../middleware/authMidleware')
const authorizeRoles = require('../middleware/roleMiddleware')

const router = express.Router()

// Public fest events listing
router.get('/fest/:festId', getFestEvents)

// Coordinator event management endpoints (authenticated + role-protected)
router.post('/coordinator/events/add', verifytoken, authorizeRoles('coordinator'), createEvent)
router.get('/coordinator/events', verifytoken, authorizeRoles('coordinator'), getCoordinatorEvents)
router.get('/coordinator/events/:id', verifytoken, authorizeRoles('coordinator'), singleEvent)
router.put('/coordinator/events/:id', verifytoken, authorizeRoles('coordinator'), updateEvent)
router.patch('/coordinator/events/:id/status', verifytoken, authorizeRoles('coordinator'), updateEventStatus)

// Event-level coordinator assignment management
router.post('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin'), assignCoordinatorsToEvent)
router.get('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), getEventCoordinators)
router.delete('/:id/coordinators/:coordinatorId', verifytoken, authorizeRoles('collegeAdmin'), unassignCoordinatorFromEvent)

module.exports = router