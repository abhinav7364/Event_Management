const express = require('express')
require('dotenv').config()

const cors = require('cors')

const app = express()

app.use(express.json())

app.use(cors({
    origin:process.env.ORIGIN
}))

const authRouter = require('./routes/authroutes.js')
const eventRouter = require('./routes/eventRoutes.js')
const userRouter = require('./routes/usersRoutes.js')
const collegeApplicationRouter = require('./routes/collegeApplicationRoutes.js')

const db = require('./database/database.js')

app.get("/",(req,res,)=>{
    res.send("Welcome to glory")
})

//Routes
app.use('/api/auth', authRouter)
app.use('/api/events', eventRouter)
app.use('/api', collegeApplicationRouter)
// app.use('/home/api/users',userRouter)


//Undefined Routes
app.use((req,res) => {
    res.status(404).json({
        message:"Page Not Found"
    })
})


const port = process.env.PORT || 3000

const startServer = async ()=>{
    try{

        await db()
        app.listen(port,()=>{
            console.log(`Server is now listening to http://localhost:${port}`)
        })
    }
    catch(err){
        console.log(err)
    }
}

startServer()