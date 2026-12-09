
const nodemailer = require("nodemailer");
const dns = require("dns").promises;

const sendEmail = async ({ to, subject, text, html }) => {
    const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
    const port = Number(process.env.SMTP_PORT) || 587;

    // Resolve SMTP hostname to IPv4
    const { address } = await dns.lookup(smtpHost, {
        family: 4
    });

    const transporter = nodemailer.createTransport({
        host: address,
        port,
        secure: port === 465,
        auth: {
            user: process.env.SMTP_USER || process.env.EMAIL_USER,
            pass: process.env.SMTP_PASS || process.env.EMAIL_PASS
        },
        tls: {
            servername: smtpHost
        }
    });

    const from =
        process.env.EMAIL_FROM ||
        process.env.SMTP_USER ||
        process.env.EMAIL_USER;

    return transporter.sendMail({
        from,
        to,
        subject,
        text,
        html
    });
};

module.exports = sendEmail;
