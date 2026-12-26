const cloudinary = require('../config/cloudinary');

const uploadToCloudinary = (fileBuffer, folder = 'evento') => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder,
                resource_type: 'image'
            },
            (error, result) => {
                if (error) return reject(error);

                resolve({
                    url: result.secure_url,
                    publicId: result.public_id
                });
            }
        );

        stream.end(fileBuffer);
    });
};

module.exports = uploadToCloudinary;