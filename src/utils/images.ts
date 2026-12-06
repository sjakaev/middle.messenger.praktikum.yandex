// Photos straight from a phone are several megabytes: they are scaled down
// before sending. GIFs stay as they are, so they keep their animation.
const MAX_SIDE = 1600;
const KEEP_AS_IS_BYTES = 600 * 1024;
const JPEG_QUALITY = 0.85;
const SENDABLE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export const isSendableImage = (file: File) => SENDABLE.includes(file.type);

// reencode: drawn anew even when small, which drops the photo metadata. Needed
// where the server cannot do it, in encrypted chats.
export async function prepareImage(file: File, reencode = false): Promise<Blob> {
    if (file.type === 'image/gif') {
        return file;
    }
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (!reencode && scale === 1 && file.size <= KEEP_AS_IS_BYTES) {
        bitmap.close();
        return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d')!;
    // JPEG has no transparency: what was transparent becomes white, not black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY);
    });
    if (reencode && blob) {
        return blob;
    }
    // Scaling down can only help; if it did not, the original goes.
    return blob && blob.size < file.size ? blob : file;
}

// The type of a picture by its first bytes: a decrypted one comes without it.
export function detectImageType(bytes: Uint8Array) {
    const text = String.fromCharCode(...bytes.subarray(0, 12));
    if (text.startsWith('\x89PNG')) {
        return 'image/png';
    }
    if (text.startsWith('GIF8')) {
        return 'image/gif';
    }
    if (text.startsWith('RIFF') && text.slice(8) === 'WEBP') {
        return 'image/webp';
    }
    return 'image/jpeg';
}
