/**
 * Preview-only helper for user-loaded local sprite pack PNGs where pixel (0,0)
 * holds an opaque palette background key color. Strips matching corner pixels
 * to alpha 0 and returns a crisp data URL.
 */
export async function chromaKeyImageFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return '';
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  if (px.length >= 4 && px[3] > 0) {
    const kr = px[0];
    const kg = px[1];
    const kb = px[2];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] === kr && px[i + 1] === kg && px[i + 2] === kb) {
        px[i + 3] = 0;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return canvas.toDataURL('image/png');
}
