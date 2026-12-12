import { describe, it, expect, afterEach } from 'vitest';
import http from 'http';
import { io as createClient } from 'socket.io-client';
import { createSocketServer } from '../../src/realtime/socketServer';
import { createChatService } from '../../src/services/chatService';
import { createGroupService } from '../../src/services/groupService';
import { createUserService } from '../../src/services/userService';
import { createGameService } from '../../src/services/gameService';

const createTestSocketEnv = async () => {
  const users = new Map([
    ['alice', { uid: 'alice', name: 'Alice', email: 'alice@test.com' }],
    ['bob', { uid: 'bob', name: 'Bob', email: 'bob@test.com' }],
    ['charlie', { uid: 'charlie', name: 'Charlie', email: 'charlie@test.com' }],
  ]);
  const chats = new Map();
  const groups = new Map([['g1', { id: 'g1', name: 'Group 1', members: ['alice', 'bob'] }]]);
  const groupMsgs = new Map();

  let seq = 1;
  const userRepository = {
    findByUids: async (uids) => {
      const m = new Map();
      uids.forEach((id) => { if (users.has(id)) m.set(id, users.get(id)); });
      return m;
    },
    findByUid: async (uid) => users.get(uid) || null,
    listContacts: async () => [],
    upsertContact: async () => {},
  };

  const chatRepository = {
    findMessageByClientId: async (cid, clientMessageId) =>
      (chats.get(cid) || []).find((m) => m.clientMessageId === clientMessageId) || null,
    createMessageAndSyncContacts: async ({ chatId, messagePayload }) => {
      const msg = { id: `msg-${seq++}`, ...messagePayload };
      if (!chats.has(chatId)) chats.set(chatId, []);
      chats.get(chatId).push(msg);
      return msg;
    },
    getMessageById: async (cid, id) => (chats.get(cid) || []).find((m) => m.id === id) || null,
    markMessageOpened: async (cid, id, updates) => {
      const m = (chats.get(cid) || []).find((item) => item.id === id);
      if (m) Object.assign(m, updates);
    },
  };

  const groupRepository = {
    findById: async (gid) => groups.get(gid) || null,
    findMessageByClientId: async (gid, clientMessageId) =>
      (groupMsgs.get(gid) || []).find((m) => m.clientMessageId === clientMessageId) || null,
    createMessageAndSyncMembers: async ({ groupId, messageData }) => {
      const msg = { id: `gmsg-${seq++}`, ...messageData };
      if (!groupMsgs.has(groupId)) groupMsgs.set(groupId, []);
      groupMsgs.get(groupId).push(msg);
      return msg;
    },
  };

  const mockAuth = {
    verifyIdToken: async (token) => {
      if (token === 'alice-token') return { uid: 'alice', email: 'alice@test.com', name: 'Alice' };
      if (token === 'bob-token') return { uid: 'bob', email: 'bob@test.com', name: 'Bob' };
      if (token === 'charlie-token') return { uid: 'charlie', email: 'charlie@test.com', name: 'Charlie' };
      throw new Error('Bad token');
    },
  };

  const services = {
    chatService: createChatService({ chatRepository, userRepository }),
    groupService: createGroupService({ groupRepository, userRepository }),
    userService: createUserService({ userRepository, mediaStorage: {} }),
    gameService: createGameService(),
  };

  const server = http.createServer();
  const { io } = createSocketServer({
    httpServer: server,
    corsOriginCheck: (_origin, cb) => cb(null, true),
    getAuth: () => mockAuth,
    services,
    repositories: { chatRepository, userRepository },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;

  return { server, io, url, chats };
};

describe('Socket.IO real-time authentication, idempotency, and authorization', () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it('rejects unauthenticated socket connections', async () => {
    const env = await createTestSocketEnv();
    cleanups.push(() => new Promise((res) => env.io.close(() => env.server.close(res))));

    const unauthClient = createClient(env.url, { reconnection: false });
    cleanups.push(async () => unauthClient.close());

    const err = await new Promise((resolve) => {
      unauthClient.on('connect_error', resolve);
    });
    expect(err.message).toMatch(/UNAUTHORIZED/);
  });

  it('delivers messages with verified identity and prevents duplicates on retry', async () => {
    const env = await createTestSocketEnv();
    cleanups.push(() => new Promise((res) => env.io.close(() => env.server.close(res))));

    const alice = createClient(env.url, { auth: { token: 'alice-token' }, reconnection: false });
    const bob = createClient(env.url, { auth: { token: 'bob-token' }, reconnection: false });
    cleanups.push(async () => { alice.close(); bob.close(); });

    await Promise.all([
      new Promise((res) => alice.on('connect', res)),
      new Promise((res) => bob.on('connect', res)),
    ]);

    const receivedByBob = [];
    bob.on('receive_message', (msg) => receivedByBob.push(msg));

    // Even if Alice tries to spoof senderUid, server overwrites with verified uid 'alice'
    const ack1 = await new Promise((resolve) => {
      alice.emit(
        'send_message',
        {
          targetUid: 'bob',
          senderUid: 'charlie-spoofed',
          text: 'Hello Bob',
          clientMessageId: 'idem-123',
        },
        resolve,
      );
    });

    expect(ack1.ok).toBe(true);
    expect(ack1.duplicate).toBe(false);

    // Retry with same clientMessageId (simulating reconnect retry)
    const ack2 = await new Promise((resolve) => {
      alice.emit(
        'send_message',
        {
          targetUid: 'bob',
          text: 'Hello Bob',
          clientMessageId: 'idem-123',
        },
        resolve,
      );
    });

    expect(ack2.ok).toBe(true);
    expect(ack2.duplicate).toBe(true);
    expect(ack2.id).toBe(ack1.id);

    await new Promise((res) => setTimeout(res, 50));
    expect(env.chats.get('alice_bob')).toHaveLength(1);
    expect(receivedByBob).toHaveLength(1);
    expect(receivedByBob[0].senderUid).toBe('alice');
  });

  it('blocks non-members from joining group rooms', async () => {
    const env = await createTestSocketEnv();
    cleanups.push(() => new Promise((res) => env.io.close(() => env.server.close(res))));

    const charlie = createClient(env.url, { auth: { token: 'charlie-token' }, reconnection: false });
    cleanups.push(async () => charlie.close());
    await new Promise((res) => charlie.on('connect', res));

    const ack = await new Promise((resolve) => {
      charlie.emit('join_group', 'g1', resolve);
    });
    expect(ack.ok).toBe(false);
    expect(ack.error).toMatch(/not a member/i);
  });
});
