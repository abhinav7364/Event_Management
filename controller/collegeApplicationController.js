const collegeApplication = require("../models/collegeApplication");
const { findById, findByIdAndUpdate } = require("../models/user");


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

const applicationApproved = async (req,res) => {
    try{
        const applicationId = req.params.id
        const application = findByIdAndUpdate(applicationId, {status:Approved})

    }
    catch(err){
        console.log(err);        
    }
}

const applicationReject = async (req,res) => {
    try{
        const applicationId = req.params.id
        const application = findByIdAndUpdate(applicationId, {status:Rejected})

    }
    catch(err){
        console.log(err);        
    }
}
module.exports = { collegeRegister , applicationApproved , applicationReject }

