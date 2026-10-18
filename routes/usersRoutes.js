const express = require('express')

const router = express.Router()

router.get('admin', (req,res)=>{
    res.json({message:"Welcome admin"})
})

router.get('coordinator', (req,res)=>{
    res.json({message:"Welcome coordinator"})
})

router.get('user', (req,res)=>{
    res.json({message:"Welcome user"})
})

module.exports = router