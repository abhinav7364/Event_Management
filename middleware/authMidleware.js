const jwt = require('jsonwebtoken')

const verfiytoken = async(req,res,next)=>{
    let authheader = req.headers.authorization

    if(authheader && authheader.startWith("Bearer")){
        const token = authheader.split("")[1]

        if(!token){
            return res.status(400).json({
                message:"no token"
            })
        }

        try{
            const decode = jwt.verify(token, process.env.JWT_SECRET)


        }
        catch(error){
            res.status(500).json({
                message:"something went wrong"
            })
        }
    }
}
