const express = require('express')
require('dotenv').config()

const cors = require('cors')

const app = express()

app.use(express.json())

app.use(cors({
    origin:"http://localhost:5173"
}))

const authRouter = require('./routes/authroutes.js')
const eventRouter = require('./routes/eventRoutes.js')
const userRouter = require('./routes/usersRoutes.js')

const db = require('./database/database.js')
const coordinator = require('./models/coordinator.js')

db()

app.get("/",(req,res,)=>{
    res.send("Welcome to glory")
})

app.use('/',authRouter)
app.use('/home/api',eventRouter)
// app.use('/home/api/users',userRouter)


const port = process.env.PORT || 3000

app.listen(port,()=>{
    console.log(`Server is now listening to http://localhost:${port}`)
})
