const {
  createInitialGameState,
  joinGameState,
  applyTicTacToeMove,
  applyTargetNumber,
  applyGuess,
  sanitizeGameForBroadcast,
} = require('../domain/gameEngine');

const createGameService = ({ gameRepository, ttlMs = 2 * 60 * 60 * 1000 } = {}) => {
  const games = new Map();

  const evictExpired = (now = Date.now()) => {
    let evicted = 0;
    for (const [id, game] of games.entries()) {
      const lastActivity = game.updatedAt || game.createdAt || 0;
      if (now - lastActivity > ttlMs) {
        games.delete(id);
        evicted += 1;
      }
    }
    return evicted;
  };

  const persistIfFinished = async (game) => {
    if (game.status === 'finished' && gameRepository) {
      await gameRepository.saveFinishedGame(game);
    }
  };

  return {
    createGame: (player1Id, player2Id, gameType = 'tictactoe') => {
      evictExpired();
      const result = createInitialGameState(player1Id, player2Id, gameType);
      if (result.error) return result;
      games.set(result.game.gameId, result.game);
      return { game: sanitizeGameForBroadcast(result.game), rawGame: result.game };
    },

    getGame: (gameId) => sanitizeGameForBroadcast(games.get(gameId)),

    joinGame: (gameId, playerId) => {
      const game = games.get(gameId);
      const updated = joinGameState(game, playerId);
      return updated ? sanitizeGameForBroadcast(updated) : null;
    },

    makeMove: async (gameId, playerId, position) => {
      const game = games.get(gameId);
      const result = applyTicTacToeMove(game, playerId, position);
      if (result.error) return result;
      await persistIfFinished(result.game);
      return { game: sanitizeGameForBroadcast(result.game) };
    },

    setTargetNumber: (gameId, playerId, value) => {
      const game = games.get(gameId);
      const result = applyTargetNumber(game, playerId, value);
      if (result.error) return result;
      return { game: sanitizeGameForBroadcast(result.game) };
    },

    makeGuess: async (gameId, playerId, value) => {
      const game = games.get(gameId);
      const result = applyGuess(game, playerId, value);
      if (result.error) return result;
      await persistIfFinished(result.game);
      return { game: sanitizeGameForBroadcast(result.game), result: result.result };
    },

    leaveGame: (gameId, playerId) => {
      const game = games.get(gameId);
      if (game && game.players.includes(playerId) && game.status === 'playing') {
        game.status = 'abandoned';
        game.winner = game.players.find((p) => p !== playerId);
        game.updatedAt = Date.now();
        return sanitizeGameForBroadcast(game);
      }
      return null;
    },

    deleteGame: (gameId) => games.delete(gameId),
    evictExpired,
    size: () => games.size,
  };
};

module.exports = { createGameService };
