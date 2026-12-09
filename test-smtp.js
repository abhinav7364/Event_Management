require("dotenv").config();

const nodemailer = require("nodemailer");
const dns = require("dns").promises;

async function testSMTP() {
    try {
        const { address } = await dns.lookup("smtp.gmail.com", {
            family: 4
        });

        console.log("Resolved Gmail IPv4:", address);

        const transporter = nodemailer.createTransport({
            host: address,
            port: 587,
            secure: false,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            },
            tls: {
                servername: "smtp.gmail.com"
            },
            logger: true
        });

        await transporter.verify();

        console.log("Nodemailer SMTP verification successful!");
    } catch (error) {
        console.error("SMTP test failed:", error);
    }
}

testSMTP();