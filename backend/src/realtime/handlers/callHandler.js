const { callTargetSchema, callSignalSchema } = require('../../domain/validators');
const { ROOMS } = require('../rooms');

const registerCallHandlers = ({ io, socket, privacyService, activeCalls, logger }) => {
  const uid = socket.data.user.uid;
  const pairKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

  const ensureCanInteract = async (targetUid) => {
    if (!privacyService?.canUsersInteract) return true;
    try {
      await privacyService.canUsersInteract(uid, targetUid);
      return true;
    } catch {
      return false;
    }
  };

  socket.on('call_user', async (rawData) => {
    const parsed = callTargetSchema.safeParse(rawData);
    if (!parsed.success) return;
    const { to, name, avatar, isVideo } = parsed.data;
    if (to === uid) return;

    if (!(await ensureCanInteract(to))) {
      socket.emit('call_error', { error: 'Calling unavailable due to privacy or block settings' });
      return;
    }

    if (activeCalls) {
      activeCalls.set(pairKey(uid, to), {
        callerUid: uid,
        calleeUid: to,
        accepted: false,
        createdAt: Date.now(),
      });
    }

    io.to(ROOMS.user(to)).emit('incoming_call', {
      from: uid,
      name: name || socket.data.user.name || 'User',
      avatar: avatar || null,
      isVideo,
    });
    logger?.debug('WebRTC call initiated', { from: uid, to, isVideo });
  });

  socket.on('accept_call', async (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    const to = parsed.data.to;
    if (to === uid) return;

    const key = pairKey(uid, to);
    if (activeCalls) {
      const existingCall = activeCalls.get(key);
      if (!existingCall || existingCall.calleeUid !== uid) {
        socket.emit('call_error', { error: 'No pending incoming call from this user' });
        return;
      }
      if (!(await ensureCanInteract(to))) {
        activeCalls.delete(key);
        socket.emit('call_error', { error: 'Calling unavailable due to privacy or block settings' });
        return;
      }
      existingCall.accepted = true;
    }

    io.to(ROOMS.user(to)).emit('call_accepted', { from: uid });
  });

  socket.on('reject_call', (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    const to = parsed.data.to;
    const key = pairKey(uid, to);
    if (activeCalls && !activeCalls.has(key)) return;
    activeCalls?.delete(key);
    io.to(ROOMS.user(to)).emit('call_rejected', { from: uid });
  });

  socket.on('webrtc_offer', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.offer) return;
    const to = parsed.data.to;
    if (activeCalls && !activeCalls.has(pairKey(uid, to))) return;
    io.to(ROOMS.user(to)).emit('webrtc_offer', {
      offer: parsed.data.offer,
      from: uid,
    });
  });

  socket.on('webrtc_answer', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.answer) return;
    const to = parsed.data.to;
    if (activeCalls && !activeCalls.has(pairKey(uid, to))) return;
    io.to(ROOMS.user(to)).emit('webrtc_answer', {
      answer: parsed.data.answer,
      from: uid,
    });
  });

  socket.on('ice_candidate', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.candidate) return;
    const to = parsed.data.to;
    if (activeCalls && !activeCalls.has(pairKey(uid, to))) return;
    io.to(ROOMS.user(to)).emit('ice_candidate', {
      candidate: parsed.data.candidate,
      from: uid,
    });
  });

  socket.on('end_call', (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    const to = parsed.data.to;
    const key = pairKey(uid, to);
    if (activeCalls && !activeCalls.has(key)) return;
    activeCalls?.delete(key);
    io.to(ROOMS.user(to)).emit('call_ended', { from: uid });
  });
};

module.exports = { registerCallHandlers };
