const ROOMS = {
  user: (uid) => `user:${uid}`,
  chat: (chatId) => `chat:${chatId}`,
  group: (groupId) => `group:${groupId}`,
  game: (gameId) => `game:${gameId}`,
  watchParty: (roomId) => `watchparty:${roomId}`,
  screenShare: (roomId) => `screenshare:${roomId}`,
};

module.exports = { ROOMS };
