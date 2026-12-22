import { randomBytes } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const signatures = {
  'image/jpeg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/webp': (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP',
};

export async function uploadImage(file, folder) {
  if (!file || !signatures[file.mimetype]?.(file.buffer)) {
    throw new HttpError(400, 'INVALID_IMAGE', 'Upload a valid JPEG, PNG, or WebP image.');
  }
  if (!config.CLOUDINARY_CLOUD_NAME || !config.CLOUDINARY_API_KEY || !config.CLOUDINARY_API_SECRET) {
    throw new HttpError(503, 'IMAGE_STORAGE_UNAVAILABLE', 'Image uploads are not configured on this server.');
  }
  cloudinary.config({
    cloud_name: config.CLOUDINARY_CLOUD_NAME,
    api_key: config.CLOUDINARY_API_KEY,
    api_secret: config.CLOUDINARY_API_SECRET,
  });
  const image = await new Promise((resolve, reject) => {
    const upload = cloudinary.uploader.upload_stream(
      { folder, public_id: randomBytes(16).toString('hex'), resource_type: 'image' },
      (error, result) => error ? reject(error) : resolve(result),
    );
    upload.end(file.buffer);
  });
  return { url: image.secure_url, publicId: image.public_id };
}
