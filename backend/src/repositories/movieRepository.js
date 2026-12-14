const { ServiceUnavailableError } = require('../domain/errors');

const createMovieRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    saveMovie: async (movie) => {
      await requireDb().collection('movies').doc(movie.movieId).set(movie);
      return movie;
    },

    findById: async (movieId) => {
      const doc = await requireDb().collection('movies').doc(movieId).get();
      return doc.exists ? { movieId: doc.id, ...doc.data() } : null;
    },

    deleteById: async (movieId) => {
      await requireDb().collection('movies').doc(movieId).delete();
    },

    findExpiredMovies: async (now = Date.now(), limit = 100) => {
      const snap = await requireDb()
        .collection('movies')
        .where('expiresAt', '<', now)
        .limit(limit)
        .get();
      return snap.docs.map((doc) => ({ movieId: doc.id, ...doc.data() }));
    },
  };
};

module.exports = { createMovieRepository };
