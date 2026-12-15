// Render uploads as an image, never as inline markup. Only a bounded PNG is shared.
export async function rasterLogo(file: File) {
  if (file.size > 2_000_000 || !['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) {
    throw new Error('Unsupported logo');
  }
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    // A viewBox-only SVG can report no intrinsic dimensions. Its own
    // preserveAspectRatio handles fitting to the square destination.
    const intrinsic = img.naturalHeight && img.naturalWidth;
    const scale = intrinsic ? 92 / Math.max(img.naturalHeight, img.naturalWidth) : 1;
    const width = intrinsic ? img.naturalWidth * scale : 92;
    const height = intrinsic ? img.naturalHeight * scale : 92;
    ctx.drawImage(img, (96 - width) / 2, (96 - height) / 2, width, height);
    const pixels = ctx.getImageData(0, 0, 96, 96).data;
    let light = 0, total = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      light += alpha * (.2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2]);
      total += alpha;
    }
    if (!total) throw new Error('Empty logo');
    return { image: canvas.toDataURL(), plate: light / total > 128 ? '#131313' : '#ffffff' };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
