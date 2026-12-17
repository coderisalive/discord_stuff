import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createAuthService } from '../../src/services/authService';
import { createUserService } from '../../src/services/userService';
import { createChatService } from '../../src/services/chatService';
import { createGroupService } from '../../src/services/groupService';
import { createUploadService } from '../../src/services/uploadService';
import { createGameService } from '../../src/services/gameService';
import { sendDirectMessageSocketSchema } from '../../src/domain/validators';

const createInMemoryHarness = () => {
  const users = new Map([
    ['alice', { uid: 'alice', firebaseUID: 'alice', name: 'Alice', email: 'alice@test.com', chatId: 'alic@1001', publicKey: 'pk-a' }],
    ['bob', { uid: 'bob', firebaseUID: 'bob', name: 'Bob', email: 'bob@test.com', chatId: 'bob#2002', publicKey: 'pk-b' }],
    ['charlie', { uid: 'charlie', firebaseUID: 'charlie', name: 'Charlie', email: 'charlie@test.com', chatId: 'char$3003', publicKey: 'pk-c' }],
  ]);
  const contacts = new Map(); // uid -> Map(contactUid -> obj)
  const meta = new Map(); // `${uid}:${chatId}` -> { clearedAt, deletedMessages }
  const chats = new Map(); // chatId -> []messages
  const groups = new Map(); // groupId -> groupData
  const groupMessages = new Map(); // groupId -> []messages
  const groupKeys = new Map(); // `${groupId}:${uid}` -> keyObj

  const userRepository = {
    findByUid: async (uid) => users.get(uid) || null,
    findByUids: async (uids) => {
      const m = new Map();
      uids.forEach((id) => { if (users.has(id)) m.set(id, users.get(id)); });
      return m;
    },
    findByChatId: async (chatId) => [...users.values()].find((u) => u.chatId === chatId) || null,
    chatIdExists: async (chatId) => [...users.values()].some((u) => u.chatId === chatId),
    create: async (uid, data) => { users.set(uid, { uid, ...data }); return users.get(uid); },
    update: async (uid, updates) => { users.set(uid, { ...users.get(uid), ...updates }); },
    listContacts: async (uid) => [...(contacts.get(uid)?.values() || [])],
    upsertContact: async (uid, cUid, data) => {
      if (!contacts.has(uid)) contacts.set(uid, new Map());
      contacts.get(uid).set(cUid, { ...(contacts.get(uid).get(cUid) || {}), ...data });
    },
    deleteContact: async (uid, cUid) => contacts.get(uid)?.delete(cUid),
    resetContactUnread: async (uid, cUid) => {
      const existing = contacts.get(uid)?.get(cUid);
      if (existing) existing.unread = 0;
    },
    getChatMeta: async (uid, cid) => meta.get(`${uid}:${cid}`) || {},
    setClearedAt: async (uid, cid, clearedAt) => {
      const k = `${uid}:${cid}`;
      meta.set(k, { ...(meta.get(k) || {}), clearedAt });
    },
    markMessageDeletedLocally: async (uid, cid, msgId) => {
      const k = `${uid}:${cid}`;
      const cur = meta.get(k) || {};
      meta.set(k, { ...cur, deletedMessages: { ...(cur.deletedMessages || {}), [msgId]: true } });
    },
  };

  let seq = 1;
  const chatRepository = {
    findMessageByClientId: async (cid, clientMessageId) =>
      (chats.get(cid) || []).find((m) => m.clientMessageId === clientMessageId) || null,
    createMessageAndSyncContacts: async ({ chatId, messagePayload, senderUid, targetUid, senderProfile, targetProfile, lastMessagePreview }) => {
      const msg = { id: `m-${seq++}`, ...messagePayload };
      if (!chats.has(chatId)) chats.set(chatId, []);
      chats.get(chatId).push(msg);
      await userRepository.upsertContact(targetUid, senderUid, { uid: senderUid, name: senderProfile.name, lastMessage: lastMessagePreview, unread: 1 });
      await userRepository.upsertContact(senderUid, targetUid, { uid: targetUid, name: targetProfile.name, lastMessage: lastMessagePreview, unread: 0 });
      return msg;
    },
    createSystemMessage: async (chatId, payload) => {
      const msg = { id: `m-${seq++}`, ...payload };
      if (!chats.has(chatId)) chats.set(chatId, []);
      chats.get(chatId).push(msg);
      return msg;
    },
    listMessages: async (chatId, { limit = 50, before = null, clearedAt = 0 } = {}) => {
      const list = (chats.get(chatId) || [])
        .filter((m) => m.timestamp >= clearedAt && (!before || m.timestamp < before))
        .sort((a, b) => a.timestamp - b.timestamp);
      return list.slice(-limit);
    },
    getMessageById: async (chatId, messageId) =>
      (chats.get(chatId) || []).find((m) => m.id === messageId) || null,
    deleteMessage: async (chatId, messageId) => {
      chats.set(chatId, (chats.get(chatId) || []).filter((m) => m.id !== messageId));
    },
    markMessagesRead: async (chatId, senderUid) => {
      let count = 0;
      (chats.get(chatId) || []).forEach((m) => {
        if (m.senderId === senderUid && !m.seen) { m.seen = true; count += 1; }
      });
      return count;
    },
    markMessageOpened: async (chatId, messageId, updates) => {
      const m = (chats.get(chatId) || []).find((item) => item.id === messageId);
      if (m) Object.assign(m, updates);
    },
  };

  const groupRepository = {
    createGroup: async ({ groupData, keyMap }) => {
      groups.set(groupData.id, groupData);
      if (keyMap) {
        Object.entries(keyMap).forEach(([uid, k]) => {
          groupKeys.set(`${groupData.id}:${uid}`, { ...k, wrapperUid: groupData.createdBy });
        });
      }
      return groupData;
    },
    findById: async (gid) => groups.get(gid) || null,
    listUserGroups: async (uid) => [...groups.values()].filter((g) => g.members.includes(uid)),
    addMember: async ({ groupId, newMemberUid }) => {
      const g = groups.get(groupId);
      if (g && !g.members.includes(newMemberUid)) g.members.push(newMemberUid);
    },
    getMemberKey: async (gid, uid) => groupKeys.get(`${gid}:${uid}`) || null,
    findMessageByClientId: async (gid, clientMessageId) =>
      (groupMessages.get(gid) || []).find((m) => m.clientMessageId === clientMessageId) || null,
    createMessageAndSyncMembers: async ({ groupId, messageData }) => {
      const msg = { id: `gm-${seq++}`, ...messageData };
      if (!groupMessages.has(groupId)) groupMessages.set(groupId, []);
      groupMessages.get(groupId).push(msg);
      return msg;
    },
    listMessages: async (gid, { limit = 50, before = null, clearedAt = 0 } = {}) => {
      const list = (groupMessages.get(gid) || [])
        .filter((m) => m.timestamp >= clearedAt && (!before || m.timestamp < before))
        .sort((a, b) => a.timestamp - b.timestamp);
      return list.slice(-limit);
    },
    getMessageById: async (gid, msgId) =>
      (groupMessages.get(gid) || []).find((m) => m.id === msgId) || null,
    deleteMessage: async (gid, msgId) => {
      groupMessages.set(gid, (groupMessages.get(gid) || []).filter((m) => m.id !== msgId));
    },
    markMessageOpened: async (gid, msgId, updates) => {
      const m = (groupMessages.get(gid) || []).find((item) => item.id === msgId);
      if (m) Object.assign(m, updates);
    },
  };

  const mockAuth = {
    verifyIdToken: async (token) => {
      if (token === 'token-alice') return { uid: 'alice', email: 'alice@test.com', name: 'Alice' };
      if (token === 'token-bob') return { uid: 'bob', email: 'bob@test.com', name: 'Bob' };
      if (token === 'token-charlie') return { uid: 'charlie', email: 'charlie@test.com', name: 'Charlie' };
      throw new Error('Invalid token');
    },
  };

  const services = {
    authService: createAuthService({ userRepository, getAuth: () => mockAuth }),
    userService: createUserService({ userRepository, mediaStorage: { deleteFile: async () => {} } }),
    chatService: createChatService({ chatRepository, userRepository }),
    groupService: createGroupService({ groupRepository, userRepository }),
    uploadService: createUploadService({
      mediaStorage: { isConfigured: () => true, uploadFile: async () => ({ fileId: 'f1', url: 'https://cdn/f1.png' }) },
      uploadRepository: { trackUpload: async () => 'u1' },
      maxBytes: 5 * 1024 * 1024,
    }),
    gameService: createGameService(),
  };

  const noopLimiter = (_req, _res, next) => next();
  const appCtx = createApp({
    firebase: {
      admin: {},
      getFirestore: () => ({}),
      getAuth: () => mockAuth,
      isFirebaseConfigured: () => true,
    },
    repositories: { userRepository, chatRepository, groupRepository },
    services,
    limiters: { apiLimiter: noopLimiter, authLimiter: noopLimiter, uploadLimiter: noopLimiter },
  });

  return { app: appCtx.app, services, chats, groupMessages };
};

describe('REST API security, authorization, pagination & group operations', () => {
  let harness;

  beforeEach(() => {
    harness = createInMemoryHarness();
  });

  it('exposes health endpoints and rejects unauthenticated protected requests', async () => {
    const live = await request(harness.app).get('/api/v1/health/live');
    expect(live.status).toBe(200);
    expect(live.body.success).toBe(true);

    const unauth = await request(harness.app).get('/api/v1/auth/me');
    expect(unauth.status).toBe(401);
    expect(unauth.body.success).toBe(false);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');

    const badToken = await request(harness.app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer expired-or-bad');
    expect(badToken.status).toBe(401);
  });

  it('enforces BOLA/IDOR authorization on direct chat history and deletion', async () => {
    const sent = await harness.services.chatService.sendDirectMessage('alice', {
      targetUid: 'bob',
      text: 'Secret hello',
      clientMessageId: 'c-1',
    });

    // Charlie (non-participant) must be blocked with 403
    const outsiderRead = await request(harness.app)
      .get(`/api/v1/messages/${sent.chatId}`)
      .set('Authorization', 'Bearer token-charlie');
    expect(outsiderRead.status).toBe(403);

    // Bob (participant) can read
    const bobRead = await request(harness.app)
      .get(`/api/v1/messages/${sent.chatId}`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobRead.status).toBe(200);
    expect(bobRead.body.data).toHaveLength(1);

    // Bob cannot globally delete Alice's message
    const bobGlobalDel = await request(harness.app)
      .delete(`/api/v1/messages/${sent.chatId}/${sent.message.id}/global`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobGlobalDel.status).toBe(403);

    // Alice (sender) can globally delete her message
    const aliceGlobalDel = await request(harness.app)
      .delete(`/api/v1/messages/${sent.chatId}/${sent.message.id}/global`)
      .set('Authorization', 'Bearer token-alice');
    expect(aliceGlobalDel.status).toBe(200);
  });

  it('enforces group membership and implements group message delete & clear', async () => {
    const createRes = await request(harness.app)
      .post('/api/v1/groups')
      .set('Authorization', 'Bearer token-alice')
      .send({ name: 'Team Alpha', members: ['alice', 'bob'] });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.data.group.id;

    // Charlie is NOT a member -> 403 on members, messages, and adding members
    const outsiderMembers = await request(harness.app)
      .get(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', 'Bearer token-charlie');
    expect(outsiderMembers.status).toBe(403);

    const outsiderInvite = await request(harness.app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ newMemberUid: 'charlie' });
    expect(outsiderInvite.status).toBe(403);

    // Send group message & verify Bob can clear locally and Alice can delete globally
    const gm = await harness.services.groupService.sendGroupMessage('alice', {
      groupId,
      text: 'Hello Team',
    });

    const bobClear = await request(harness.app)
      .delete(`/api/v1/groups/${groupId}/messages`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobClear.status).toBe(200);

    const bobMessages = await request(harness.app)
      .get(`/api/v1/groups/${groupId}/messages`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobMessages.status).toBe(200);
    expect(bobMessages.body.data).toHaveLength(0);

    const aliceDelete = await request(harness.app)
      .delete(`/api/v1/groups/${groupId}/messages/${gm.message.id}/global`)
      .set('Authorization', 'Bearer token-alice');
    expect(aliceDelete.status).toBe(200);
  });

  it('supports cursor pagination on message history', async () => {
    const cid = 'alice_bob';
    harness.chats.set(cid, [
      { id: 'm1', senderId: 'alice', text: '1', timestamp: 1000 },
      { id: 'm2', senderId: 'bob', text: '2', timestamp: 2000 },
      { id: 'm3', senderId: 'alice', text: '3', timestamp: 3000 },
    ]);

    const page1 = await request(harness.app)
      .get(`/api/v1/messages/${cid}?limit=2`)
      .set('Authorization', 'Bearer token-alice');
    expect(page1.status).toBe(200);
    expect(page1.body.data.map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(page1.body.meta.nextCursor).toBe(2000);

    const page2 = await request(harness.app)
      .get(`/api/v1/messages/${cid}?limit=2&before=2000`)
      .set('Authorization', 'Bearer token-alice');
    expect(page2.status).toBe(200);
    expect(page2.body.data.map((m) => m.id)).toEqual(['m1']);
  });

  it('blocks unauthenticated ChatID email disclosure, returns uniform 401 on login-with-chatid, revokes tokens on password change, and blocks javascript: media URLs', async () => {
    const res = await request(harness.app)
      .post('/api/v1/auth/resolve-identifier')
      .send({ identifier: 'alic@1001' });
    expect(res.status).toBe(403);

    const revoked = [];
    const updated = [];
    const authSvc = createAuthService({
      userRepository: {
        findByChatId: async (id) =>
          id === 'alic@1001' ? { uid: 'alice', email: 'alice@test.com' } : null,
      },
      getAuth: () => ({
        createCustomToken: async (uid) => `custom-${uid}`,
        updateUser: async (uid, data) => updated.push({ uid, data }),
        revokeRefreshTokens: async (uid) => revoked.push(uid),
      }),
      httpClient: {
        post: async (_url, body) => {
          if (body.password !== 'GoodPass123!') throw new Error('INVALID_PASSWORD');
          return { data: { localId: 'alice' } };
        },
      },
      firebaseApiKey: 'test-firebase-api-key',
    });

    await expect(
      authSvc.loginWithChatId({ identifier: 'nonexistent_999', password: 'GoodPass123!' }),
    ).rejects.toThrow('Invalid Chat ID or password');
    await expect(
      authSvc.loginWithChatId({ identifier: 'alic@1001', password: 'WrongPassword' }),
    ).rejects.toThrow('Invalid Chat ID or password');

    const okLogin = await authSvc.loginWithChatId({
      identifier: 'alic@1001',
      password: 'GoodPass123!',
    });
    expect(okLogin.customToken).toBe('custom-alice');

    await authSvc.changePassword(
      { uid: 'alice', email: 'alice@test.com' },
      { oldPassword: 'GoodPass123!', newPassword: 'NewPass456!', confirmPassword: 'NewPass456!' },
    );
    expect(updated).toHaveLength(1);
    expect(revoked).toEqual(['alice']);

    const parsedBadUrl = sendDirectMessageSocketSchema.safeParse({
      targetUid: 'bob',
      imageUrl: 'javascript:alert(1)',
    });
    expect(parsedBadUrl.success).toBe(false);
  });
});
