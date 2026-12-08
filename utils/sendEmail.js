const nodemailer = require("nodemailer");

/**
 * Sends an email using SMTP credentials configured in environment variables.
 */
const sendEmail = async ({ to, subject, text, html }) => {
    const port = Number(process.env.SMTP_PORT) || 587;
    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
            user: process.env.SMTP_USER || process.env.EMAIL_USER,
            pass: process.env.SMTP_PASS || process.env.EMAIL_PASS
        }
    });

    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.EMAIL_USER;

    return transporter.sendMail({
        from,
        to,
        subject,
        text,
        html
    });
};

module.exports = sendEmail;
