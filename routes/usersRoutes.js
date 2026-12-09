const express = require('express')
const verfiytoken = require('../middleware/authMidleware')

const router = express.Router()

// Placeholder role test routes (currently unmounted in server.js)
router.get('/admin', verfiytoken, (req,res)=>{
    res.json({message:"Welcome admin"})
})

router.get('/coordinator', verfiytoken, (req,res)=>{
    res.json({message:"Welcome coordinator"})
})

router.get('/user', (req,res)=>{
    res.json({message:"Welcome user"})
})

module.exports = router