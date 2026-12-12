const { v4: uuidv4 } = require('uuid');

const WINNING_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const checkTicTacToeWinner = (board) => {
  for (const [a, b, c] of WINNING_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  return null;
};

const createInitialGameState = (player1Id, player2Id, gameType = 'tictactoe') => {
  if (!player1Id || !player2Id || player1Id === player2Id) {
    return { error: 'Two distinct players are required' };
  }
  if (!['tictactoe', 'numberguess'].includes(gameType)) {
    return { error: 'Unsupported game type' };
  }

  return {
    game: {
      gameId: uuidv4(),
      gameType,
      players: [player1Id, player2Id],
      board: gameType === 'tictactoe' ? Array(9).fill('') : null,
      targetNumber: null,
      guesses: [],
      maxAttempts: 10,
      attempts: 0,
      currentTurn: player1Id,
      winner: null,
      status: 'waiting',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      moves: 0,
    },
  };
};

const joinGameState = (game, playerId) => {
  if (!game || !game.players.includes(playerId)) return null;
  if (game.gameType === 'tictactoe' && game.status === 'waiting') {
    game.status = 'playing';
    game.updatedAt = Date.now();
  }
  return game;
};

const applyTicTacToeMove = (game, playerId, position) => {
  if (!game || game.gameType !== 'tictactoe') return { error: 'Invalid game' };
  if (game.status !== 'playing' || game.winner) return { error: 'Invalid game state' };
  if (!game.players.includes(playerId)) return { error: 'Not a participant' };
  if (game.currentTurn !== playerId) return { error: 'Not your turn' };
  if (!Number.isInteger(position) || position < 0 || position > 8) {
    return { error: 'Position must be an integer between 0 and 8' };
  }
  if (game.board[position] !== '') return { error: 'Already occupied' };

  const symbol = game.players[0] === playerId ? 'X' : 'O';
  game.board[position] = symbol;
  game.moves += 1;
  game.updatedAt = Date.now();

  const winnerSymbol = checkTicTacToeWinner(game.board);
  if (winnerSymbol) {
    game.winner = playerId;
    game.status = 'finished';
  } else if (game.moves === 9) {
    game.winner = 'draw';
    game.status = 'finished';
  } else {
    game.currentTurn = game.players.find((p) => p !== playerId);
  }

  return { game };
};

const applyTargetNumber = (game, playerId, value) => {
  if (!game || game.gameType !== 'numberguess') return { error: 'Invalid game' };
  if (game.status !== 'waiting') return { error: 'Target number is already set' };
  if (game.players[0] !== playerId) return { error: 'Only the picker can set the number' };

  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 100) {
    return { error: 'Target number must be an integer between 1 and 100' };
  }

  game.targetNumber = num;
  game.status = 'playing';
  game.currentTurn = game.players[1];
  game.updatedAt = Date.now();
  return { game };
};

const applyGuess = (game, playerId, value) => {
  if (!game || game.status !== 'playing' || game.gameType !== 'numberguess') {
    return { error: 'Invalid game state' };
  }
  if (game.players[1] !== playerId) return { error: 'Only the guesser can make moves' };

  const guessVal = Number(value);
  if (!Number.isInteger(guessVal) || guessVal < 1 || guessVal > 100) {
    return { error: 'Guess must be an integer between 1 and 100' };
  }

  game.attempts += 1;
  game.updatedAt = Date.now();
  let result;

  if (guessVal === game.targetNumber) {
    result = 'correct';
    game.winner = playerId;
    game.status = 'finished';
  } else if (guessVal < game.targetNumber) {
    result = 'low';
  } else {
    result = 'high';
  }

  game.guesses.push({ value: guessVal, result, timestamp: Date.now() });

  if (game.attempts >= game.maxAttempts && result !== 'correct') {
    game.status = 'finished';
    game.winner = 'system';
  }

  return { game, result };
};

/**
 * Redacts secret targetNumber before broadcasting to the guesser while game is active.
 */
const sanitizeGameForBroadcast = (game) => {
  if (!game) return null;
  if (game.gameType === 'numberguess' && game.status !== 'finished') {
    const { targetNumber, ...rest } = game;
    return { ...rest, hasTargetNumber: targetNumber !== null };
  }
  return game;
};

module.exports = {
  checkTicTacToeWinner,
  createInitialGameState,
  joinGameState,
  applyTicTacToeMove,
  applyTargetNumber,
  applyGuess,
  sanitizeGameForBroadcast,
};
