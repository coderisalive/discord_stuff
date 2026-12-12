const cron = require('node-cron');

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

const runCleanupPass = async ({ uploadRepository, mediaStorage, logger, now = Date.now() }) => {
  if (!mediaStorage.isConfigured()) {
    return { deleted: 0, skipped: true };
  }

  const threshold = now - FORTY_EIGHT_HOURS_MS;
  const expired = await uploadRepository.findExpiredUploads(threshold);

  if (!expired.length) {
    return { deleted: 0, skipped: false };
  }

  let deleted = 0;
  for (const file of expired) {
    try {
      await mediaStorage.deleteFile(file.fileId);
      await uploadRepository.deleteUploadRecord(file.id);
      deleted += 1;
    } catch (err) {
      logger?.error('Failed to delete expired media file', {
        fileId: file.fileId,
        error: err,
      });
      if (err?.status === 404 || err?.message?.toLowerCase().includes('not found')) {
        await uploadRepository.deleteUploadRecord(file.id);
      }
    }
  }

  logger?.info('Expired upload cleanup pass complete', { deleted, totalFound: expired.length });
  return { deleted, skipped: false };
};

const initCleanupJob = ({ uploadRepository, mediaStorage, logger }) => {
  const task = cron.schedule('0 * * * *', async () => {
    try {
      await runCleanupPass({ uploadRepository, mediaStorage, logger });
    } catch (err) {
      logger?.error('Fatal error in cleanup job', { error: err });
    }
  });

  logger?.info('Media cleanup job scheduled (hourly)');
  return task;
};

module.exports = { initCleanupJob, runCleanupPass, FORTY_EIGHT_HOURS_MS };
