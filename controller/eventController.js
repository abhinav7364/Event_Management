const event = require('../models/event')
const Coordinator = require('../models/coordinator')

const createEvent = async (req,res)=>{
    try{
        const { title , venue , date  } = req.body

        const coordinatorId = req.user.id

        const coordinator = await Coordinator.findById(coordinatorId);

        if(!coordinator){
            return res.status(401).json({
                message:"Coordinator not found",
            })
        }

        const newEvent = await event.create({
            title,venue,date,coordinator: coordinatorId
        })

        res.status(200).json({
            message:"Event created",
            Event:newEvent
        })
    }
    catch(error){
        
        console.log("Event creation error:", error);

        res.status(400).json({
            message:"Sometning went wrong"
        })
        console.log(error)
    }
}

const getCoordinatorEvents = async (req, res) => {
    try {
        const coordinatorId = req.user.id;

        const events = await event.find({
            coordinator: coordinatorId
        });

        res.status(200).json({
            message: "Events fetched successfully",
            events
        });

    } catch (error) {
        console.log("Error fetching events:", error);

        res.status(500).json({
            message: "Something went wrong"
        });
    }
};

module.exports = { createEvent }