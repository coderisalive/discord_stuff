const path = require('path');

const ALLOWED_VIDEO_FORMATS = {
  'video/mp4': ['.mp4', '.m4v'],
  'video/webm': ['.webm'],
  'video/x-matroska': ['.mkv'],
  'video/quicktime': ['.mov'],
};

const EXTENSION_TO_CONTAINER = {
  '.mp4': 'mp4',
  '.m4v': 'mp4',
  '.mov': 'mov',
  '.webm': 'webm',
  '.mkv': 'matroska',
};

const isAllowedVideoDeclaration = (fileName, mimeType) => {
  const ext = path.extname(fileName || '').toLowerCase();
  const allowedExts = ALLOWED_VIDEO_FORMATS[mimeType];
  if (!allowedExts) return false;
  return allowedExts.includes(ext);
};

/**
 * Inspects binary container header bytes to reject spoofed extensions/MIME types.
 * - MP4/MOV (ISO Base Media File Format): 'ftyp' at byte offset 4..8
 * - WebM/MKV (EBML): 0x1A 0x45 0xDF 0xA3 at byte offset 0..4
 */
const verifyVideoMagicBytes = (headerBuffer) => {
  if (!Buffer.isBuffer(headerBuffer) || headerBuffer.length < 12) {
    return { valid: false, detectedContainer: null };
  }

  // EBML header (WebM / Matroska)
  if (
    headerBuffer[0] === 0x1a &&
    headerBuffer[1] === 0x45 &&
    headerBuffer[2] === 0xdf &&
    headerBuffer[3] === 0xa3
  ) {
    const asciiWindow = headerBuffer.subarray(0, Math.min(64, headerBuffer.length)).toString('ascii');
    const detectedContainer = asciiWindow.includes('webm') ? 'webm' : 'matroska';
    return { valid: true, detectedContainer };
  }

  // ISO BMFF 'ftyp' box (MP4 / QuickTime MOV)
  const boxType = headerBuffer.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const brand = headerBuffer.subarray(8, 12).toString('ascii').trim();
    const detectedContainer = brand === 'qt' ? 'mov' : 'mp4';
    return { valid: true, detectedContainer };
  }

  return { valid: false, detectedContainer: null };
};

const sanitizeDisplayFileName = (name) => {
  const base = path.basename(name || 'movie.mp4');
  return base.replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 180) || 'movie.mp4';
};

module.exports = {
  ALLOWED_VIDEO_FORMATS,
  EXTENSION_TO_CONTAINER,
  isAllowedVideoDeclaration,
  verifyVideoMagicBytes,
  sanitizeDisplayFileName,
};
