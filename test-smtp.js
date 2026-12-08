require("dotenv").config();
const nodemailer = require("nodemailer");

const port = Number(process.env.SMTP_PORT) || 587;

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    },
    logger: true,
    debug: true
});

transporter.verify()
    .then(() => console.log("Nodemailer SMTP verification successful"))
    .catch(err => console.error("Nodemailer SMTP verification failed:", err));