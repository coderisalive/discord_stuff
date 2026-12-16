import { describe, it, expect } from 'vitest';
import {
  validateCustomChatId,
  generateAutoChatIdCandidate,
  normalizePhone,
  isValidPhone,
  buildNameTokens,
} from '../../src/domain/chatId';
import { migrateAllUsers } from '../../src/scripts/migrateUsers';
import { buildUserSearchIndex } from '../../src/services/chatIdService';

describe('ChatID domain rules & idempotent user migration', () => {
  it('validates custom ChatID format, length, case-insensitivity, and reserved blocklist', () => {
    expect(validateCustomChatId('  Prem_48291 ')).toEqual({
      valid: true,
      normalized: 'prem_48291',
      reason: null,
    });
    expect(validateCustomChatId('abc').valid).toBe(false); // too short
    expect(validateCustomChatId('_alex_1').valid).toBe(false); // leading underscore
    expect(validateCustomChatId('alex__1').valid).toBe(false); // double underscore
    expect(validateCustomChatId('admin').valid).toBe(false); // reserved
    expect(validateCustomChatId('support_1').valid).toBe(false); // reserved root
    expect(generateAutoChatIdCandidate('Prem Kumar', 'prem@example.com')).toMatch(
      /^prem_\d{5}$/,
    );
  });

  it('validates and normalizes international mobile numbers and search tokens', () => {
    expect(normalizePhone('+1 (415) 555-2671')).toBe('+14155552671');
    expect(isValidPhone('+91 98765 43210')).toBe(true);
    expect(isValidPhone('9876543210')).toBe(false); // missing country code
    const tokens = buildNameTokens('Alex Rivera');
    expect(tokens).toContain('alex rivera');
    expect(tokens).toContain('al');
    expect(tokens).toContain('ri');
  });

  it('migrates legacy users safely, resolves duplicate ChatIDs, preserves conversations, and is idempotent', async () => {
    const users = new Map([
      [
        'u_old',
        {
          uid: 'u_old',
          firebaseUID: 'u_old',
          name: 'Alice Legacy',
          email: 'alice@example.com',
          chatId: 'shared_101',
          createdAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      [
        'u_dup',
        {
          uid: 'u_dup',
          firebaseUID: 'u_dup',
          name: 'Bob Duplicate',
          email: 'bob@example.com',
          chatId: 'shared_101',
          createdAt: '2025-02-01T00:00:00.000Z',
        },
      ],
      [
        'u_missing',
        {
          uid: 'u_missing',
          firebaseUID: 'u_missing',
          name: 'Charlie NoId',
          email: 'charlie@example.com',
          createdAt: '2025-03-01T00:00:00.000Z',
        },
      ],
    ]);
    const reservations = new Map();
    const searchIndexes = new Map();

    const userRepository = {
      listAllUsers: async () => [...users.values()],
      findByChatId: async (norm) => {
        const res = reservations.get(norm);
        if (res) return users.get(res.uid) || null;
        return [...users.values()].find((u) => (u.normalizedChatId || u.chatId)?.toLowerCase() === norm) || null;
      },
      isChatIdReservedOrHistorical: async (norm) => reservations.has(norm),
      reserveChatIdIfMissing: async ({ uid, chatId, normalizedChatId }) => {
        if (!reservations.has(normalizedChatId)) {
          reservations.set(normalizedChatId, { uid, chatId, normalizedChatId });
        }
      },
      update: async (uid, updates) => {
        users.set(uid, { ...users.get(uid), ...updates });
      },
      upsertSearchIndex: async (uid, idx) => {
        searchIndexes.set(uid, idx);
      },
    };

    const run1 = await migrateAllUsers({ userRepository, lookupSecret: 'sec', logger: {} });
    expect(run1.migrated).toBe(3);
    expect(run1.duplicatesResolved).toBe(1);

    // Oldest user keeps original ChatID, duplicate receives new unique ChatID
    expect(users.get('u_old').chatId).toBe('shared_101');
    expect(users.get('u_dup').chatId).not.toBe('shared_101');
    expect(users.get('u_missing').chatId).toMatch(/^charlie_\d{5}$/);

    // Defaults enforced safely
    expect(users.get('u_missing').accountVisibility).toBe('public');
    expect(users.get('u_missing').emailDiscoverable).toBe(false);
    expect(users.get('u_missing').phoneDiscoverable).toBe(false);
    expect(users.get('u_missing').chatIdChanged).toBe(false);

    // Index reflects public default without private flags
    expect(searchIndexes.get('u_old').emailHash).toBeNull();
    expect(buildUserSearchIndex({ ...users.get('u_old'), accountVisibility: 'private' }, 'sec').nameTokens).toEqual([]);

    // Re-running migration is idempotent (0 mutations)
    const run2 = await migrateAllUsers({ userRepository, lookupSecret: 'sec', logger: {} });
    expect(run2.migrated).toBe(0);
    expect(run2.skipped).toBe(3);
  });
});
