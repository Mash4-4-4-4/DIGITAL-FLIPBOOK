/** Compresses images to a maximum 1600 px edge in WebP at quality .82; videos above 15 MB are rejected before local storage. */
export async function compressMedia(file: File): Promise<Blob> {
  if (file.type.startsWith('video/')) { if (file.size > 15 * 1024 * 1024) throw new Error('Videos must be 15 MB or smaller.'); return file; }
  if (!file.type.startsWith('image/')) throw new Error('Choose an image or video file.');
  const bitmap = await createImageBitmap(file); const scale = Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width*scale); canvas.height = Math.round(bitmap.height*scale);
  const context = canvas.getContext('2d'); if (!context) throw new Error('Image compression is unavailable in this browser.');
  context.drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
  return await new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not compress this image.')),'image/webp',.82));
}
