import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/domain/errors';
import { buildNameTokens, normalizeChatId, normalizeFullName } from '../../src/domain/chatId';

const createPrivacyHarness = () => {
  const users = new Map();
  const reservations = new Map();
  const historical = new Map();
  const searchIndexes = new Map();
  const contacts = new Map();
  const meta = new Map();
  const chats = new Map();
  const requests = new Map();
  const blocked = new Map();

  let txLock = Promise.resolve();
  const runExclusive = (fn) => {
    const next = txLock.then(fn, fn);
    txLock = next.catch(() => {});
    return next;
  };

  const userRepository = {
    findByUid: async (uid) => (users.has(uid) ? { ...users.get(uid) } : null),
    findByUids: async (uids) => {
      const m = new Map();
      uids.forEach((id) => {
        if (users.has(id)) m.set(id, { ...users.get(id) });
      });
      return m;
    },
    findByChatId: async (chatId) => {
      const norm = normalizeChatId(chatId);
      const res = reservations.get(norm);
      if (res && users.has(res.uid)) return { ...users.get(res.uid) };
      const u = [...users.values()].find((x) => normalizeChatId(x.normalizedChatId || x.chatId) === norm);
      return u ? { ...u } : null;
    },
    chatIdExists: async (cid) => {
      const norm = normalizeChatId(cid);
      return reservations.has(norm) || historical.has(norm);
    },
    isChatIdReservedOrHistorical: async (cid) => {
      const norm = normalizeChatId(cid);
      return reservations.has(norm) || historical.has(norm);
    },
    createWithChatId: async ({ uid, userData, normalizedChatId, searchIndex }) =>
      runExclusive(async () => {
        if (users.has(uid)) throw new Error('User already exists');
        if (reservations.has(normalizedChatId) || historical.has(normalizedChatId)) {
          throw new Error('Collision');
        }
        users.set(uid, { uid, ...userData });
        reservations.set(normalizedChatId, { uid, chatId: userData.chatId, normalizedChatId });
        if (searchIndex) searchIndexes.set(uid, searchIndex);
        return users.get(uid);
      }),
    changeChatIdAtomically: async ({ uid, newChatId, newNormalizedChatId, buildSearchIndex }) =>
      runExclusive(async () => {
        const current = users.get(uid);
        if (!current) throw new NotFoundError('User not found');
        if (current.chatIdChanged === true) {
          throw new ForbiddenError('Your one-time ChatID change has been used.');
        }
        if (reservations.has(newNormalizedChatId) || historical.has(newNormalizedChatId)) {
          throw new ConflictError('This ChatID is already taken or unavailable');
        }
        const oldNorm = normalizeChatId(current.normalizedChatId || current.chatId);
        if (oldNorm) {
          reservations.delete(oldNorm);
          historical.set(oldNorm, { previousOwnerUid: uid, normalizedChatId: oldNorm });
        }
        reservations.set(newNormalizedChatId, { uid, chatId: newChatId, normalizedChatId: newNormalizedChatId });
        const nextUser = {
          ...current,
          chatId: newChatId,
          normalizedChatId: newNormalizedChatId,
          chatIdChanged: true,
          chatIdChangedAt: new Date().toISOString(),
        };
        users.set(uid, nextUser);
        if (buildSearchIndex) searchIndexes.set(uid, buildSearchIndex(nextUser));
        return nextUser;
      }),
    update: async (uid, updates) => {
      users.set(uid, { ...users.get(uid), ...updates });
    },
    upsertSearchIndex: async (uid, idx) => {
      searchIndexes.set(uid, idx);
    },
    findSearchIndexByChatId: async (norm) =>
      [...searchIndexes.values()].find((idx) => idx.normalizedChatId === normalizeChatId(norm)) || null,
    searchPublicIndexesByNameToken: async (token, { limit = 15 } = {}) =>
      [...searchIndexes.values()]
        .filter((idx) => idx.accountVisibility === 'public' && (idx.nameTokens || []).includes(token))
        .slice(0, limit),
    searchPublicIndexesByEmailHash: async (hash) =>
      [...searchIndexes.values()].filter(
        (idx) => idx.accountVisibility === 'public' && idx.emailHash === hash,
      ),
    searchPublicIndexesByPhoneHash: async (hash) =>
      [...searchIndexes.values()].filter(
        (idx) => idx.accountVisibility === 'public' && idx.phoneHash === hash,
      ),
    listContacts: async (uid) => [...(contacts.get(uid)?.values() || [])],
    upsertContact: async (uid, cUid, data) => {
      if (!contacts.has(uid)) contacts.set(uid, new Map());
      contacts.get(uid).set(cUid, { ...(contacts.get(uid).get(cUid) || {}), ...data });
    },
    deleteContact: async (uid, cUid) => contacts.get(uid)?.delete(cUid),
    getChatMeta: async (uid, cid) => meta.get(`${uid}:${cid}`) || {},
  };

  let msgSeq = 1;
  const chatRepository = {
    findMessageByClientId: async () => null,
    createMessageAndSyncContacts: async ({ chatId, messagePayload, senderUid, targetUid }) => {
      const msg = { id: `m-${msgSeq++}`, ...messagePayload };
      if (!chats.has(chatId)) chats.set(chatId, []);
      chats.get(chatId).push(msg);
      await userRepository.upsertContact(senderUid, targetUid, { uid: targetUid });
      await userRepository.upsertContact(targetUid, senderUid, { uid: senderUid });
      return msg;
    },
    listMessages: async (cid) => chats.get(cid) || [],
  };

  const messageRequestRepository = {
    buildPairId: (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`),
    findByPairId: async (id) => (requests.has(id) ? { ...requests.get(id) } : null),
    findByUsers: async (a, b) => {
      const id = a < b ? `${a}_${b}` : `${b}_${a}`;
      return requests.has(id) ? { ...requests.get(id) } : null;
    },
    upsert: async (id, data) => {
      requests.set(id, { ...data });
      return requests.get(id);
    },
    update: async (id, updates) => {
      requests.set(id, { ...requests.get(id), ...updates });
    },
    listIncoming: async (uid, { status = 'all' } = {}) =>
      [...requests.values()].filter(
        (r) => r.recipientUid === uid && (status === 'all' || r.status === status),
      ),
    listOutgoing: async (uid, { status = 'all' } = {}) =>
      [...requests.values()].filter(
        (r) => r.senderUid === uid && (status === 'all' || r.status === status),
      ),
  };

  const blockedUserRepository = {
    block: async ({ blockerUid, blockedUid, blockedSnapshot }) => {
      const rec = { id: `${blockerUid}_${blockedUid}`, blockerUid, blockedUid, ...blockedSnapshot, createdAt: Date.now() };
      blocked.set(rec.id, rec);
      return rec;
    },
    unblock: async ({ blockerUid, blockedUid }) => {
      blocked.delete(`${blockerUid}_${blockedUid}`);
    },
    isBlockedBetween: async (a, b) => {
      const ab = blocked.has(`${a}_${b}`);
      const ba = blocked.has(`${b}_${a}`);
      return { blocked: ab || ba, blockedByA: ab, blockedByB: ba };
    },
    listBlockedByUser: async (uid) => [...blocked.values()].filter((r) => r.blockerUid === uid),
  };

  const mockAuth = {
    verifyIdToken: async (token) => {
      if (token === 't-alice') return { uid: 'alice', email: 'alice@example.com', name: 'Alice Patel' };
      if (token === 't-bob') return { uid: 'bob', email: 'bob@example.com', name: 'Bob Sharma' };
      if (token === 't-eve') return { uid: 'eve', email: 'eve@example.com', name: 'Eve Private' };
      throw new Error('Invalid token');
    },
  };

  const noopLimiter = (_req, _res, next) => next();
  const appCtx = createApp({
    firebase: {
      admin: {},
      getFirestore: () => ({}),
      getAuth: () => mockAuth,
      isFirebaseConfigured: () => true,
    },
    repositories: {
      userRepository,
      chatRepository,
      messageRequestRepository,
      blockedUserRepository,
    },
    limiters: { apiLimiter: noopLimiter, authLimiter: noopLimiter, uploadLimiter: noopLimiter },
  });

  // Helper check for normalize imports lint hygiene
  void buildNameTokens;
  void normalizeFullName;

  return { app: appCtx.app, appCtx, users, reservations, historical };
};

describe('Account Privacy, ChatID One-Time Policy, Discovery & Hybrid Messaging', () => {
  let env;

  beforeEach(async () => {
    env = createPrivacyHarness();
    // Register Alice (public default), Bob (public), Eve (will become private)
    await request(env.app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer t-alice')
      .send({ fullName: 'Alice Patel', mobileNumber: '+919876543210' });
    await request(env.app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer t-bob')
      .send({ fullName: 'Bob Sharma', mobileNumber: '+14155552671' });
    await request(env.app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer t-eve')
      .send({ fullName: 'Eve Private', mobileNumber: '+442079460199' });
  });

  it('sets PUBLIC defaults, generates unique <name>_<5digits> ChatID, and validates mobile format', async () => {
    const me = await request(env.app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer t-alice');
    expect(me.status).toBe(200);
    expect(me.body.data.accountVisibility).toBe('public');
    expect(me.body.data.emailDiscoverable).toBe(false);
    expect(me.body.data.phoneDiscoverable).toBe(false);
    expect(me.body.data.chatIdChanged).toBe(false);
    expect(me.body.data.chatId).toMatch(/^alice_\d{5}$/);

    const badPhone = await request(env.app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer t-alice')
      .send({ mobileNumber: '9876543210' });
    expect(badPhone.status).toBe(400);
  });

  it('enforces ChatID availability, atomic one-time change, concurrent safety, and historical locking', async () => {
    const avail1 = await request(env.app)
      .get('/api/v1/chat-id/availability?chatId=alice_prime')
      .set('Authorization', 'Bearer t-alice');
    expect(avail1.status).toBe(200);
    expect(avail1.body.data.available).toBe(true);

    const reservedCheck = await request(env.app)
      .get('/api/v1/chat-id/availability?chatId=admin')
      .set('Authorization', 'Bearer t-alice');
    expect(reservedCheck.body.data.available).toBe(false);

    const oldChatId = env.users.get('alice').chatId;

    // Concurrent race between Alice and Bob trying to claim the same ChatID
    const [resA, resB] = await Promise.all([
      request(env.app)
        .put('/api/v1/chat-id')
        .set('Authorization', 'Bearer t-alice')
        .send({ newChatId: 'Shared_Target' }),
      request(env.app)
        .put('/api/v1/chat-id')
        .set('Authorization', 'Bearer t-bob')
        .send({ newChatId: 'shared_target' }),
    ]);
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Ensure Alice claimed or claim a distinct ID if Bob won
    const aliceWon = resA.status === 200;
    const aliceToken = aliceWon ? 't-alice' : 't-bob';
    const otherToken = aliceWon ? 't-bob' : 't-alice';

    // Second change for whoever won must be permanently rejected (403)
    const secondChange = await request(env.app)
      .put('/api/v1/chat-id')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ newChatId: 'another_id_99' });
    expect(secondChange.status).toBe(403);

    // Old ChatID must be permanently retired in historicalChatIds and unusable by anyone else
    if (aliceWon) {
      expect(env.historical.has(oldChatId)).toBe(true);
      const claimOld = await request(env.app)
        .put('/api/v1/chat-id')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ newChatId: oldChatId });
      expect(claimOld.status).toBe(409);
    }
  });

  it('enforces Public vs Private discovery rules and redacts PII fields from search results', async () => {
    const eveChatId = env.users.get('eve').chatId;
    const bobChatId = env.users.get('bob').chatId;

    // Set Eve to PRIVATE even with email/phone toggles turned on -> private must win
    await request(env.app)
      .put('/api/v1/privacy')
      .set('Authorization', 'Bearer t-eve')
      .send({ accountVisibility: 'private', emailDiscoverable: true, phoneDiscoverable: true });

    // 1. Public search by name (both explicit mode=name and mode=auto) finds Bob and excludes PII
    const pubName = await request(env.app)
      .get('/api/v1/users/search?q=Bob&mode=name')
      .set('Authorization', 'Bearer t-alice');
    expect(pubName.status).toBe(200);
    expect(pubName.body.data).toHaveLength(1);
    expect(pubName.body.data[0].chatId).toBe(bobChatId);
    expect(pubName.body.data[0].email).toBeUndefined();
    expect(pubName.body.data[0].mobileNumber).toBeUndefined();
    expect(pubName.body.data[0].firebaseUID).toBeUndefined();

    const pubAutoSingleWord = await request(env.app)
      .get('/api/v1/users/search?q=Sharma&mode=auto')
      .set('Authorization', 'Bearer t-alice');
    expect(pubAutoSingleWord.status).toBe(200);
    expect(pubAutoSingleWord.body.data).toHaveLength(1);
    expect(pubAutoSingleWord.body.data[0].chatId).toBe(bobChatId);

    // 2. Public email discovery defaults OFF -> hidden, then ON -> discoverable
    const bobEmailOff = await request(env.app)
      .get('/api/v1/users/search?q=bob@example.com&mode=email')
      .set('Authorization', 'Bearer t-alice');
    expect(bobEmailOff.body.data).toHaveLength(0);

    await request(env.app)
      .put('/api/v1/privacy')
      .set('Authorization', 'Bearer t-bob')
      .send({ emailDiscoverable: true, phoneDiscoverable: true });

    const bobEmailOn = await request(env.app)
      .get('/api/v1/users/search?q=bob@example.com&mode=email')
      .set('Authorization', 'Bearer t-alice');
    expect(bobEmailOn.body.data).toHaveLength(1);

    const bobPhoneOn = await request(env.app)
      .get('/api/v1/users/search?q=%2B14155552671&mode=phone')
      .set('Authorization', 'Bearer t-alice');
    expect(bobPhoneOn.body.data).toHaveLength(1);

    // 10-digit Indian phone lookup works in both auto and phone modes once phoneDiscoverable is enabled
    await request(env.app)
      .put('/api/v1/privacy')
      .set('Authorization', 'Bearer t-alice')
      .send({ phoneDiscoverable: true });

    const aliceIndian10Auto = await request(env.app)
      .get('/api/v1/users/search?q=9876543210&mode=auto')
      .set('Authorization', 'Bearer t-bob');
    expect(aliceIndian10Auto.status).toBe(200);
    expect(aliceIndian10Auto.body.data).toHaveLength(1);
    expect(aliceIndian10Auto.body.data[0].chatId).toBe(env.users.get('alice').chatId);

    // 3. Private account must NOT appear via name-only, email, or phone
    const privName = await request(env.app)
      .get('/api/v1/users/search?q=Eve&mode=name')
      .set('Authorization', 'Bearer t-alice');
    expect(privName.body.data).toHaveLength(0);

    const privEmail = await request(env.app)
      .get('/api/v1/users/search?q=eve@example.com&mode=email')
      .set('Authorization', 'Bearer t-alice');
    expect(privEmail.body.data).toHaveLength(0);

    const privPhone = await request(env.app)
      .get('/api/v1/users/search?q=%2B442079460199&mode=phone')
      .set('Authorization', 'Bearer t-alice');
    expect(privPhone.body.data).toHaveLength(0);

    // 4. Private account IS discoverable via exact ChatID and exact Name + ChatID
    const privChatId = await request(env.app)
      .get(`/api/v1/users/search?q=${eveChatId}&mode=chatId`)
      .set('Authorization', 'Bearer t-alice');
    expect(privChatId.body.data).toHaveLength(1);
    expect(privChatId.body.data[0].accountVisibility).toBe('private');

    const privComboBad = await request(env.app)
      .get(`/api/v1/users/search?mode=nameChatId&name=WrongName&chatId=${eveChatId}`)
      .set('Authorization', 'Bearer t-alice');
    expect(privComboBad.body.data).toHaveLength(0);

    const privComboGood = await request(env.app)
      .get(`/api/v1/users/search?mode=nameChatId&name=Eve%20Private&chatId=${eveChatId}`)
      .set('Authorization', 'Bearer t-alice');
    expect(privComboGood.body.data).toHaveLength(1);
  });

  it('enforces hybrid direct messaging for Public accounts and message requests for Private accounts', async () => {
    const bobChatId = env.users.get('bob').chatId;
    const eveChatId = env.users.get('eve').chatId;

    await request(env.app)
      .put('/api/v1/privacy')
      .set('Authorization', 'Bearer t-eve')
      .send({ accountVisibility: 'private' });

    // Public account allows direct chat initiation and reuses existing chat cleanly
    const direct1 = await request(env.app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', 'Bearer t-alice')
      .send({ chatId: bobChatId });
    expect(direct1.status).toBe(201);

    const direct2 = await request(env.app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', 'Bearer t-alice')
      .send({ chatId: bobChatId });
    expect(direct2.status).toBe(200);
    expect(direct2.body.data.reused).toBe(true);

    // Direct initiation or direct message to Private account before acceptance is rejected (403)
    const blockedDirect = await request(env.app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', 'Bearer t-alice')
      .send({ chatId: eveChatId });
    expect(blockedDirect.status).toBe(403);

    await expect(
      env.appCtx.services.chatService.sendDirectMessage('alice', {
        targetUid: 'eve',
        text: 'Bypass test',
      }),
    ).rejects.toThrow(/private/i);

    // Send message request to Eve
    const reqRes = await request(env.app)
      .post('/api/v1/message-requests')
      .set('Authorization', 'Bearer t-alice')
      .send({ recipientChatId: eveChatId, introMessage: 'Hi Eve, want to connect!' });
    expect(reqRes.status).toBe(201);
    const reqId = reqRes.body.data.id;

    // Duplicate pending request prevented (409)
    const dupReq = await request(env.app)
      .post('/api/v1/message-requests')
      .set('Authorization', 'Bearer t-alice')
      .send({ recipientChatId: eveChatId, introMessage: 'Again!' });
    expect(dupReq.status).toBe(409);

    // Sender cannot accept their own request (403)
    const selfAccept = await request(env.app)
      .post(`/api/v1/message-requests/${reqId}/respond`)
      .set('Authorization', 'Bearer t-alice')
      .send({ action: 'accept' });
    expect(selfAccept.status).toBe(403);

    // Eve accepts -> messaging becomes enabled
    const eveAccept = await request(env.app)
      .post(`/api/v1/message-requests/${reqId}/respond`)
      .set('Authorization', 'Bearer t-eve')
      .send({ action: 'accept' });
    expect(eveAccept.status).toBe(200);
    expect(eveAccept.body.data.status).toBe('accepted');

    const sentAfter = await env.appCtx.services.chatService.sendDirectMessage('alice', {
      targetUid: 'eve',
      text: 'Thanks for accepting!',
    });
    expect(sentAfter.message.text).toBe('Thanks for accepting!');

    // Eve blocks Alice -> subsequent messages rejected & hidden from search
    const blockRes = await request(env.app)
      .post('/api/v1/privacy/block')
      .set('Authorization', 'Bearer t-eve')
      .send({ targetChatId: env.users.get('alice').chatId });
    expect(blockRes.status).toBe(201);

    await expect(
      env.appCtx.services.chatService.sendDirectMessage('alice', {
        targetUid: 'eve',
        text: 'Blocked msg',
      }),
    ).rejects.toThrow(/unavailable/i);

    // Adding a blocked user as a contact is also rejected (403)
    const blockedContactRes = await request(env.app)
      .post('/api/v1/users/contacts')
      .set('Authorization', 'Bearer t-alice')
      .send({
        contact: { firebaseUID: 'eve', name: 'Spoofed Name', avatar: 'https://evil.test/x.png' },
      });
    expect(blockedContactRes.status).toBe(403);
  });
});
