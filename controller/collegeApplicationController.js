const collegeApplication = require("../models/collegeApplication");


const collegeRegister = async(req,res)=>{
    try{
        
        const { collegeName,  officialEmail,  address, contactPerson } = req.body
        
        const application = await collegeApplication.create({
            collegeName,  officialEmail,  address, contactPerson
        })
        
        res.status(200).json({
            message:"Application Submitted Successfully",
            data:application
        });
    }
    catch(err){
        console.error(err)
    }
}

module.exports = { collegeRegister }

