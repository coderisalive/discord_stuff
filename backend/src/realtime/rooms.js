const ROOMS = {
  user: (uid) => `user:${uid}`,
  chat: (chatId) => `chat:${chatId}`,
  group: (groupId) => `group:${groupId}`,
  game: (gameId) => `game:${gameId}`,
};

module.exports = { ROOMS };
