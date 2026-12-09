const event = require('../models/event')
const Coordinator = require('../models/coordinator')

/**
 * Creates a new event owned by the authenticated coordinator.
 */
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

/**
 * Returns all events belonging to the authenticated coordinator.
 */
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

/**
 * Fetches a single event by ID, scoped to the authenticated coordinator.
 */
const singleEvent = async (req, res) => {
    try {     

        const { id } = req.params

        const coordinatorId = req.user.id

        const selectedEvent = await event.findOne({
            _id: id,
            coordinator: coordinatorId
        })

        if (!selectedEvent) {
            return res.status(404).json({
                message: "Event not found"
            })
        }

        res.status(200).json({
            message: "Event fetched successfully",
            event: selectedEvent
        })

    }
    catch (error) {

        console.log("Error fetching single event:", error)

        res.status(500).json({
            message: "Something went wrong"
        })

    }
}

module.exports = { createEvent , getCoordinatorEvents , singleEvent }