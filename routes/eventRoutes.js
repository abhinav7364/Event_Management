const express = require('express')
const { createEvent, getCoordinatorEvents, singleEvent } = require('../controller/eventController')
const verifytoken = require('../middleware/authMidleware')

const router = express.Router()

// Coordinator event management endpoints (authenticated via JWT)
router.post('/coordinator/events/add', verifytoken, createEvent)
router.get('/coordinator/events', verifytoken, getCoordinatorEvents)
router.get('/coordinator/events/:id', verifytoken, singleEvent)


module.exports = router