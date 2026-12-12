import { describe, it, expect } from 'vitest';
import {
  buildDirectChatId,
  parseDirectChatId,
  isDirectChatParticipant,
  generateUniqueChatId,
} from '../../src/domain/chatId';

describe('chatId domain helpers', () => {
  it('builds deterministic canonical chat IDs regardless of argument order', () => {
    expect(buildDirectChatId('uidB', 'uidA')).toBe('uidA_uidB');
    expect(buildDirectChatId('uidA', 'uidB')).toBe('uidA_uidB');
  });

  it('rejects self-chat or missing UIDs', () => {
    expect(() => buildDirectChatId('uidA', 'uidA')).toThrow();
    expect(() => buildDirectChatId('', 'uidB')).toThrow();
  });

  it('validates participant membership accurately', () => {
    const cid = buildDirectChatId('alice1', 'bob2');
    expect(parseDirectChatId(cid)).toEqual(['alice1', 'bob2']);
    expect(isDirectChatParticipant(cid, 'alice1')).toBe(true);
    expect(isDirectChatParticipant(cid, 'bob2')).toBe(true);
    expect(isDirectChatParticipant(cid, 'eve3')).toBe(false);
  });

  it('retries colliding Chat IDs and falls back when exhausted', async () => {
    let calls = 0;
    const candidate = await generateUniqueChatId(
      async () => {
        calls += 1;
        return calls < 3;
      },
      'Alice',
      'alice@example.com',
    );
    expect(calls).toBe(3);
    expect(candidate).toMatch(/^alic[@#$]\d{4}$/);

    const fallback = await generateUniqueChatId(async () => true, 'Alice', 'alice@example.com');
    expect(fallback).toMatch(/^alic#\d{5}$/);
  });
});
