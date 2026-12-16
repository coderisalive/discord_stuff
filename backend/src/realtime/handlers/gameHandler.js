const {
  createGameSocketSchema,
  joinGameSocketSchema,
  makeMoveSocketSchema,
  gameNumberSocketSchema,
} = require('../../domain/validators');
const { buildDirectChatId } = require('../../domain/chatId');
const { ROOMS } = require('../rooms');

const registerGameHandlers = ({
  io,
  socket,
  gameService,
  chatRepository,
  userRepository,
  privacyService,
  logger,
}) => {
  const uid = socket.data.user.uid;

  socket.on('create_game', async (rawData, ack) => {
    const parsed = createGameSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      socket.emit('game_error', { error: 'Invalid create_game payload' });
      if (typeof ack === 'function') ack({ ok: false, error: 'Invalid payload' });
      return;
    }

    try {
      const { targetUid, gameType, senderName } = parsed.data;
      if (privacyService) {
        await privacyService.canUsersInteract(uid, targetUid);
      }
      const result = gameService.createGame(uid, targetUid, gameType);
      if (result.error) {
        socket.emit('game_error', { error: result.error });
        return;
      }

      const gameId = result.game.gameId;
      socket.join(ROOMS.game(gameId));

      const chatId = buildDirectChatId(uid, targetUid);
      const sender = await userRepository.findByUid(uid);

      const gameMsgPayload = {
        senderId: uid,
        senderName: sender?.name || senderName || 'User',
        text: `🎮 Join my game of ${gameType === 'tictactoe' ? 'Tic-Tac-Toe' : 'Number Guess'}!`,
        type: 'game_invite',
        gameId,
        gameType,
        timestamp: Date.now(),
        isEncrypted: false,
      };

      const savedMsg = await chatRepository.createSystemMessage(chatId, gameMsgPayload);

      io.to(ROOMS.user(targetUid)).emit('receive_message', savedMsg);
      socket.emit('game_created', { gameId, message: savedMsg });
      if (typeof ack === 'function') ack({ ok: true, gameId });
    } catch (err) {
      logger?.error('Socket create_game error', { uid, error: err });
      socket.emit('game_error', { error: 'Failed to create game' });
    }
  });

  socket.on('join_game', (rawData) => {
    const parsed = joinGameSocketSchema.safeParse(rawData);
    if (!parsed.success) return;

    const game = gameService.joinGame(parsed.data.gameId, uid);
    if (game) {
      socket.join(ROOMS.game(parsed.data.gameId));
      io.to(ROOMS.game(parsed.data.gameId)).emit('game_update', game);
    } else {
      socket.emit('game_error', { error: 'Game not found or unauthorized' });
    }
  });

  socket.on('make_move', async (rawData) => {
    const parsed = makeMoveSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      socket.emit('game_error', { error: 'Invalid move payload' });
      return;
    }

    try {
      const { gameId, position } = parsed.data;
      const result = await gameService.makeMove(gameId, uid, position);
      if (result.game) {
        io.to(ROOMS.game(gameId)).emit('game_update', result.game);
      } else {
        socket.emit('game_error', { error: result.error });
      }
    } catch (err) {
      logger?.error('Socket make_move error', { uid, error: err });
      socket.emit('game_error', { error: 'Failed to process move' });
    }
  });

  socket.on('set_target_number', (rawData) => {
    const parsed = gameNumberSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      socket.emit('game_error', { error: 'Target number must be between 1 and 100' });
      return;
    }

    const { gameId, value } = parsed.data;
    const result = gameService.setTargetNumber(gameId, uid, value);
    if (result.game) {
      io.to(ROOMS.game(gameId)).emit('game_update', result.game);
    } else {
      socket.emit('game_error', { error: result.error });
    }
  });

  socket.on('make_guess', async (rawData) => {
    const parsed = gameNumberSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      socket.emit('game_error', { error: 'Guess must be between 1 and 100' });
      return;
    }

    try {
      const { gameId, value } = parsed.data;
      const result = await gameService.makeGuess(gameId, uid, value);
      if (result.game) {
        io.to(ROOMS.game(gameId)).emit('game_update', result.game);
      } else {
        socket.emit('game_error', { error: result.error });
      }
    } catch (err) {
      logger?.error('Socket make_guess error', { uid, error: err });
      socket.emit('game_error', { error: 'Failed to process guess' });
    }
  });
};

module.exports = { registerGameHandlers };
