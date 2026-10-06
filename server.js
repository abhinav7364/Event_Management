const express = require('express')
require('dotenv').config()

const app = express()

app.use(express.json())

const authRouter = require('./routes/authroutes.js')

const db = require('./database/database.js')
db()

app.get("/",(req,res,)=>{
    res.send("Welcome to glory")
})

app.use('/home',authRouter)

const port = process.env.PORT || 3000

console.log(port)

app.listen(port,()=>{
    console.log(`Server is now listening to http://localhost:${port}`)
})
