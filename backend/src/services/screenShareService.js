const { ForbiddenError, ConflictError } = require('../domain/errors');

/**
 * Coordinates 1:1 (extensible to multi-viewer) screen-sharing room memberships and media state.
 */
const createScreenShareService = ({ userRepository }) => {
  // roomId -> { hostId, maxParticipants, participants: Map<uid, state> }
  const rooms = new Map();

  const serializeRoom = (roomId, room) => ({
    roomId,
    hostId: room.hostId,
    participants: [...room.participants.values()],
  });

  return {
    joinRoom: async (uid, roomId) => {
      let room = rooms.get(roomId);
      if (!room) {
        room = {
          hostId: uid,
          maxParticipants: 2,
          participants: new Map(),
        };
        rooms.set(roomId, room);
      }

      if (!room.participants.has(uid) && room.participants.size >= room.maxParticipants) {
        throw new ConflictError('Screen sharing room is full');
      }

      const profile = userRepository ? await userRepository.findByUid(uid) : null;
      if (!room.participants.has(uid)) {
        room.participants.set(uid, {
          uid,
          name: profile?.name || 'User',
          avatar: profile?.avatar || '',
          isHost: uid === room.hostId,
          micMuted: false,
          cameraOn: false,
          screenSharing: false,
          hasSystemAudio: false,
          joinedAt: Date.now(),
        });
      }

      return serializeRoom(roomId, room);
    },

    assertMember: (uid, roomId) => {
      const room = rooms.get(roomId);
      if (!room || !room.participants.has(uid)) {
        throw new ForbiddenError('You are not a participant of this screen share room');
      }
      return room;
    },

    updateParticipantState: (uid, roomId, updates) => {
      const room = rooms.get(roomId);
      if (!room || !room.participants.has(uid)) {
        throw new ForbiddenError('Not a participant of this screen share room');
      }
      const current = room.participants.get(uid);
      const next = {
        ...current,
        ...(typeof updates.micMuted === 'boolean' ? { micMuted: updates.micMuted } : {}),
        ...(typeof updates.cameraOn === 'boolean' ? { cameraOn: updates.cameraOn } : {}),
        ...(typeof updates.screenSharing === 'boolean' ? { screenSharing: updates.screenSharing } : {}),
        ...(typeof updates.hasSystemAudio === 'boolean' ? { hasSystemAudio: updates.hasSystemAudio } : {}),
      };
      room.participants.set(uid, next);
      return serializeRoom(roomId, room);
    },

    leaveRoom: (uid, roomId) => {
      const room = rooms.get(roomId);
      if (!room) return null;
      room.participants.delete(uid);
      if (room.participants.size === 0) {
        rooms.delete(roomId);
        return { roomId, hostId: null, participants: [] };
      }
      if (room.hostId === uid) {
        const nextHost = room.participants.values().next().value;
        room.hostId = nextHost.uid;
        nextHost.isHost = true;
      }
      return serializeRoom(roomId, room);
    },

    leaveAllForUser: (uid) => {
      const affected = [];
      for (const [roomId, room] of rooms.entries()) {
        if (!room.participants.has(uid)) continue;
        room.participants.delete(uid);
        if (room.participants.size === 0) {
          rooms.delete(roomId);
          affected.push({ roomId, hostId: null, participants: [] });
        } else {
          if (room.hostId === uid) {
            const nextHost = room.participants.values().next().value;
            room.hostId = nextHost.uid;
            nextHost.isHost = true;
          }
          affected.push(serializeRoom(roomId, room));
        }
      }
      return affected;
    },

    getRoomState: (roomId) => {
      const room = rooms.get(roomId);
      return room ? serializeRoom(roomId, room) : null;
    },
  };
};

module.exports = { createScreenShareService };
