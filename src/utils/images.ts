// Photos straight from a phone are several megabytes: they are scaled down
// before sending. GIFs stay as they are, so they keep their animation.
const MAX_SIDE = 1600;
const KEEP_AS_IS_BYTES = 600 * 1024;
const JPEG_QUALITY = 0.85;
const SENDABLE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export const isSendableImage = (file: File) => SENDABLE.includes(file.type);

export async function prepareImage(file: File): Promise<Blob> {
    if (file.type === 'image/gif') {
        return file;
    }
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= KEEP_AS_IS_BYTES) {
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
    // Scaling down can only help; if it did not, the original goes.
    return blob && blob.size < file.size ? blob : file;
}
