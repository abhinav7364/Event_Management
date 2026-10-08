const event = require('../models/event')

const createEvent = async (req,res)=>{
    try{
        const { title , place , date , time } = req.body

        const newEvent = await event.create({
            title,place,date,time
        })

        res.status(200).json({
            message:"Event created"
        })
    }
    catch(error){
        res.status(400).json({
            message:"Sometning went wrong"
        })
        console.log(error)
    }
}

module.exports = { createEvent }