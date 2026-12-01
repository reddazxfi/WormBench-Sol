import type { StageTheme } from '../../stage/types';

/**
 * Decodes a WA PNG image map (where `#000000` palette index 0 represents empty
 * sky/air) into a `StageTheme` suitable for the Unified Stage.
 */
export async function loadWaMapPng(file: File): Promise<StageTheme> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] === 0 && px[i + 1] === 0 && px[i + 2] === 0) {
        px[i + 3] = 0;
      }
    }
    ctx.putImageData(data, 0, 0);
  }
  bitmap.close();

  const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Custom PNG Map';
  return {
    id: `map:${cleanName.toLowerCase().replace(/[^a-z0-9_-]+/g, '_')}`,
    name: cleanName,
    source: 'user-map-png',
    skyTop: '#071222',
    skyMid: '#0d1e36',
    skyBottom: '#162d4d',
    isNight: true,
    mapCanvas: canvas,
    waterColor: '#13315c',
    gridColor: 'rgba(148, 163, 184, 0.08)',
  };
}
