const { execFile } = require('child_process');
const path = require('path');
const { EXTENSION_TO_CONTAINER } = require('../domain/videoSignature');

const execFileAsync = (cmd, args, timeoutMs = 10000) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(err);
      return resolve(stdout);
    });
  });

const parseFfprobeJson = (rawJson, fileSize) => {
  const parsed = JSON.parse(rawJson);
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const format = parsed.format || {};

  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const width = videoStream?.width ? Number(videoStream.width) : null;
  const height = videoStream?.height ? Number(videoStream.height) : null;
  const resolution = width && height ? `${width}x${height}` : null;
  const duration = format.duration ? Number(format.duration) : null;

  return {
    duration: Number.isFinite(duration) ? duration : null,
    width,
    height,
    resolution,
    videoCodec: videoStream?.codec_name || null,
    audioCodec: audioStream?.codec_name || null,
    containerFormat: format.format_name || null,
    fileSize: format.size ? Number(format.size) : fileSize,
    probeEngine: 'ffprobe',
  };
};

const createMediaProbe = ({ ffprobePath = 'ffprobe', execFn = execFileAsync, logger } = {}) => ({
  probeFile: async ({ filePath, fileSize, detectedContainer }) => {
    const ext = path.extname(filePath || '').toLowerCase();
    try {
      const stdout = await execFn(ffprobePath, [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ]);
      return parseFfprobeJson(stdout, fileSize);
    } catch (err) {
      logger?.warn('ffprobe unavailable or failed; using container metadata fallback', {
        ffprobePath,
        reason: err?.code || err?.message,
      });

      return {
        duration: null,
        width: null,
        height: null,
        resolution: null,
        videoCodec: null,
        audioCodec: null,
        containerFormat: detectedContainer || EXTENSION_TO_CONTAINER[ext] || 'unknown',
        fileSize,
        probeEngine: 'fallback',
      };
    }
  },
});

module.exports = { createMediaProbe, parseFfprobeJson };
