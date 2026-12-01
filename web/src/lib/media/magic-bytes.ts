export interface ValidatedMediaMagic {
  valid: boolean;
  ext: string;
  mime: string;
  mediaKind: 'image' | 'video';
}

/**
 * Validate image & video magic bytes to reject disguised executables or payloads.
 */
export function validateMediaMagicBytes(buffer: Buffer): ValidatedMediaMagic {
  if (buffer.length < 12) {
    return { valid: false, ext: '', mime: '', mediaKind: 'image' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, ext: 'jpg', mime: 'image/jpeg', mediaKind: 'image' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, ext: 'png', mime: 'image/png', mediaKind: 'image' };
  }

  // WebP: RIFF .... WEBP
  const riff = buffer.toString('ascii', 0, 4);
  const webp = buffer.toString('ascii', 8, 12);
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { valid: true, ext: 'webp', mime: 'image/webp', mediaKind: 'image' };
  }

  // WebM / Matroska video: EBML header 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { valid: true, ext: 'webm', mime: 'video/webm', mediaKind: 'video' };
  }

  // ISO BMFF (HEIC/AVIF images & MP4/MOV walkthrough videos): [4 bytes len] 'ftyp' [brand]
  const ftyp = buffer.toString('ascii', 4, 8);
  if (ftyp === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12).toLowerCase();
    if (['heic', 'heix', 'mif1', 'msf1'].includes(brand)) {
      return { valid: true, ext: 'heic', mime: 'image/heic', mediaKind: 'image' };
    }
    if (brand === 'avif') {
      return { valid: true, ext: 'avif', mime: 'image/avif', mediaKind: 'image' };
    }
    if (brand === 'qt  ') {
      return { valid: true, ext: 'mov', mime: 'video/quicktime', mediaKind: 'video' };
    }
    if (['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'm4v ', '3gp4', '3gp5'].includes(brand)) {
      return { valid: true, ext: 'mp4', mime: 'video/mp4', mediaKind: 'video' };
    }
  }

  return { valid: false, ext: '', mime: '', mediaKind: 'image' };
}
