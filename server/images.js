import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Everything uploaded is re-encoded to WebP: smaller files, and the photo
// metadata (camera, GPS position) does not go along with them.
const AVATAR_SIDE = 256;
const PICTURE_SIDE = 1600;
const ANIMATION_SIDE = 800;
const QUALITY = 80;
// A GIF is decoded as all its frames at once: a long one would not fit in memory.
const MAX_ANIMATION_PIXELS = 20 * 1000 * 1000;

// The container has little memory: one picture at a time, nothing kept around.
sharp.concurrency(1);
sharp.cache(false);

export class UnreadableImageError extends Error {}

async function write(dir, output, extension) {
    const name = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), output);
    return name;
}

async function encode(pipeline) {
    try {
        return await pipeline.webp({ quality: QUALITY }).toBuffer();
    } catch {
        throw new UnreadableImageError('The image could not be read');
    }
}

// Square, like the generated ones; an animated avatar keeps only its first frame.
export async function saveAvatar(buffer, dir) {
    const output = await encode(sharp(buffer, { autoOrient: true })
        .resize(AVATAR_SIDE, AVATAR_SIDE, { fit: 'cover' }));
    return write(dir, output, '.webp');
}

// GIFs stay animated. One that is too long, or that WebP would not make
// smaller, is kept as it is: a GIF carries no photo metadata anyway.
async function encodeAnimation(buffer) {
    try {
        const output = await sharp(buffer, {
            animated: true, limitInputPixels: MAX_ANIMATION_PIXELS,
        })
            .resize(ANIMATION_SIDE, ANIMATION_SIDE, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: QUALITY })
            .toBuffer();
        return output.length < buffer.length ? output : null;
    } catch {
        return null;
    }
}

export async function savePicture(buffer, mimetype, dir) {
    if (mimetype === 'image/gif') {
        const animation = await encodeAnimation(buffer);
        return animation ? write(dir, animation, '.webp') : write(dir, buffer, '.gif');
    }
    const output = await encode(sharp(buffer, { autoOrient: true })
        .resize(PICTURE_SIDE, PICTURE_SIDE, { fit: 'inside', withoutEnlargement: true }));
    return write(dir, output, '.webp');
}

// A picture encrypted in the browser: the server cannot look into it, it keeps it as it is.
export const saveEncryptedFile = (buffer, dir) => write(dir, buffer, '.bin');
