const Razorpay = require('razorpay');

/**
 * Returns a configured Razorpay SDK client using server-side environment variables.
 */
const getRazorpayClient = () => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
        const err = new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured');
        err.code = 'RAZORPAY_CONFIG_MISSING';
        throw err;
    }

    return new Razorpay({
        key_id: keyId,
        key_secret: keySecret
    });
};

module.exports = { getRazorpayClient };
