const cron = require('node-cron');

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

const runCleanupPass = async ({
  uploadRepository,
  mediaStorage,
  movieRepository,
  movieStorage,
  pendingSignupRepository,
  logger,
  now = Date.now(),
}) => {
  let deleted = 0;

  if (mediaStorage?.isConfigured?.()) {
    const threshold = now - FORTY_EIGHT_HOURS_MS;
    const expired = await uploadRepository.findExpiredUploads(threshold);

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
  }

  let deletedMovies = 0;
  if (movieRepository && movieStorage) {
    try {
      const expiredMovies = await movieRepository.findExpiredMovies(now);
      for (const movie of expiredMovies) {
        await movieStorage.deleteMovieFile(movie.storageReference);
        await movieRepository.deleteById(movie.movieId);
        deletedMovies += 1;
      }
    } catch (err) {
      logger?.warn('Expired watch-party movie cleanup encountered an error', { error: err });
    }
  }

  let deletedPendingSignups = 0;
  if (pendingSignupRepository) {
    try {
      const expiredSignups = await pendingSignupRepository.findExpired(now);
      for (const pending of expiredSignups) {
        await pendingSignupRepository.deleteById(pending.id);
        deletedPendingSignups += 1;
      }
    } catch (err) {
      logger?.warn('Expired pending signup cleanup encountered an error', { error: err });
    }
  }

  if (deleted > 0 || deletedMovies > 0 || deletedPendingSignups > 0) {
    logger?.info('Cleanup pass complete', { deleted, deletedMovies, deletedPendingSignups });
  }
  return {
    deleted,
    ...(movieRepository ? { deletedMovies } : {}),
    ...(pendingSignupRepository ? { deletedPendingSignups } : {}),
    skipped: !mediaStorage?.isConfigured?.(),
  };
};

const initCleanupJob = ({
  uploadRepository,
  mediaStorage,
  movieRepository,
  movieStorage,
  pendingSignupRepository,
  logger,
}) => {
  const task = cron.schedule('0 * * * *', async () => {
    try {
      await runCleanupPass({
        uploadRepository,
        mediaStorage,
        movieRepository,
        movieStorage,
        pendingSignupRepository,
        logger,
      });
    } catch (err) {
      logger?.error('Fatal error in cleanup job', { error: err });
    }
  });

  logger?.info('Media cleanup job scheduled (hourly)');
  return task;
};

module.exports = { initCleanupJob, runCleanupPass, FORTY_EIGHT_HOURS_MS };
