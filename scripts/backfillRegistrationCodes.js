require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const connectDB = require('../database/database');
const Registration = require('../models/registration');

/**
 * One-time migration script to assign unique registrationCode values to legacy registrations.
 */
const backfillRegistrationCodes = async () => {
    await connectDB();

    const legacyRegistrations = await Registration.find({
        $or: [{ registrationCode: { $exists: false } }, { registrationCode: null }, { registrationCode: '' }]
    }).select('_id');

    let updatedCount = 0;

    for (const reg of legacyRegistrations) {
        let assigned = false;
        for (let attempt = 0; attempt < 10 && !assigned; attempt++) {
            const candidate = `EVT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
            try {
                await Registration.updateOne(
                    { _id: reg._id, $or: [{ registrationCode: { $exists: false } }, { registrationCode: null }, { registrationCode: '' }] },
                    { $set: { registrationCode: candidate } }
                );
                assigned = true;
                updatedCount++;
            } catch (err) {
                if (!err || err.code !== 11000) throw err;
            }
        }
    }

    console.log(`Backfilled registrationCode for ${updatedCount} legacy registration(s).`);
    await mongoose.disconnect();
};

backfillRegistrationCodes().catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
});
