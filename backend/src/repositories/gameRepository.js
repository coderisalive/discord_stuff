const { ServiceUnavailableError } = require('../domain/errors');

const createGameRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    saveFinishedGame: async (game) => {
      await requireDb().collection('games').doc(game.gameId).set({
        ...game,
        finishedAt: Date.now(),
      });
    },
  };
};

module.exports = { createGameRepository };
