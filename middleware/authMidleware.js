const jwt = require('jsonwebtoken')

/**
 * Verifies the Bearer access token from the Authorization header and attaches { id, role } to req.user.
 */
const verifytoken = ( req, res, next )=>{
    let authheader = req.headers.authorization

    if(authheader && authheader.startsWith("Bearer ")){
        const token = authheader.split(" ")[1]

        if(!token){
            return res.status(400).json({
                message:"Token is required"
            })
        }

        try{
            const decode = jwt.verify(token, process.env.JWT_SECRET)

            // Reject refresh tokens or other non-access tokens at protected endpoints
            if(decode.type !== "access"){
                return res.status(401).json({
                    message:"Invalid access token"
                })
            }

            req.user = {
                id: decode.id,
                role: decode.role
            }

            next()
        }
        catch(error){
            res.status(401).json({
                message:"invalid token"
            })
        }
    }

    else{
        return res.status(401).json({
            message:"No header"
        })
    }
}

module.exports =  verifytoken 
