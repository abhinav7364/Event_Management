const express = require('express')
require('dotenv').config()

const app = express()

app.use(express.json())

const authRouter = require('./routes/authroutes.js')
const eventRouter = require('./routes/eventRoutes.js')

const db = require('./database/database.js')
const coordinator = require('./models/coordinator.js')

db()

app.get("/",(req,res,)=>{
    res.send("Welcome to glory")
})

app.use('/home',authRouter)
app.use('/home/api',eventRouter)

const port = process.env.PORT || 3000

console.log(port)

app.listen(port,()=>{
    console.log(`Server is now listening to http://localhost:${port}`)
})
