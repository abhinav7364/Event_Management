const express = require('express')
const { createEvent } = require('../controller/eventController')

const router = express.Router()

router.post('/coordinator/events/add',createEvent)

module.exports = router