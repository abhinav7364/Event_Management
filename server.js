const express = require('express')
const path = require('path')
require('dotenv').config()

const cors = require('cors')
const cookieParser = require('cookie-parser')

const app = express()

// Capture raw JSON body for Razorpay webhook signature verification before express.json() parses requests
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }))

// Parse incoming JSON payloads and cookies
app.use(express.json())
app.use(cookieParser())

// Restrict browser requests to the configured frontend origin and allow HttpOnly cookie credentials
app.use(cors({
    origin: process.env.ORIGIN,
    credentials: true
}))

// Serve static event images from public/images
app.use('/images', express.static(path.join(__dirname, 'public', 'images')))

const authRouter = require('./routes/authroutes.js')
const eventRouter = require('./routes/eventRoutes.js')
const userRouter = require('./routes/usersRoutes.js')
const collegeApplicationRouter = require('./routes/collegeApplicationRoutes.js')
const festRouter = require('./routes/festRoutes.js')
const collegeRouter = require('./routes/collegeRoutes.js')
const teamRouter = require('./routes/teamRoutes.js')
const registrationRouter = require('./routes/registrationRoutes.js')
const invitationRouter = require('./routes/invitationRoutes.js')
const paymentRouter = require('./routes/paymentRoutes.js')
const checkInRouter = require('./routes/checkInRoutes.js')

const db = require('./database/database.js')

// Health check / root endpoint
app.get("/", (req, res,) => {
    res.send("Welcome to glory")
})

// API route mounts
app.use('/api/auth', authRouter)
app.use('/api/events', eventRouter)
app.use('/api/fests', festRouter)
app.use('/api/colleges', collegeRouter)
app.use('/api/teams', teamRouter)
app.use('/api/registrations', registrationRouter)
app.use('/api/invitations', invitationRouter)
app.use('/api/payments', paymentRouter)
app.use('/api/check-in', checkInRouter)
app.use('/api', collegeApplicationRouter)
// app.use('/home/api/users',userRouter)


// Fallback handler for unmatched routes
app.use((req, res) => {
    res.status(404).json({
        message: "Page Not Found"
    })
})


const port = process.env.PORT || 3000

/**
 * Connects to MongoDB before starting the HTTP listener so requests never run without DB access.
 */
const startServer = async () => {
    try {

        await db()
        app.listen(port, () => {
            console.log(`Server is now listening to http://localhost:${port}`)
        })
    }
    catch (err) {
        console.log(err)
    }
}

startServer()