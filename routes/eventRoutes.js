const express = require('express')
const { createEvent } = require('../controller/eventController')
const verifytoken = require('../middleware/authMidleware')

const router = express.Router()

router.post('/coordinator/events/add', verifytoken, createEvent)

module.exports = router