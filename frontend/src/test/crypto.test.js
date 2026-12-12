import { describe, it, expect } from 'vitest';
import {
  uint8ToBase64,
  base64ToUint8,
  generateGroupKey,
  exportSymmetricKey,
  importSymmetricKey,
  encryptMessage,
  decryptMessage,
} from '../utils/crypto';

describe('E2EE crypto utilities', () => {
  it('round-trips base64 encoding/decoding without stack overflow on large buffers', () => {
    const big = new Uint8Array(128 * 1024);
    for (let i = 0; i < big.length; i += 1) big[i] = i % 256;
    const encoded = uint8ToBase64(big);
    const decoded = base64ToUint8(encoded);
    expect(decoded.length).toBe(big.length);
    expect(decoded[0]).toBe(0);
    expect(decoded[12345]).toBe(12345 % 256);
  });

  it('encrypts and decrypts messages with both object and 3-arg signatures', async () => {
    const key = await generateGroupKey();
    const raw = await exportSymmetricKey(key);
    const imported = await importSymmetricKey(raw);

    const encrypted = await encryptMessage('Top secret payload 🔐', imported);
    expect(encrypted.ciphertext).toBeTruthy();
    expect(encrypted.iv).toBeTruthy();

    // Canonical object form
    expect(await decryptMessage(encrypted, imported)).toBe('Top secret payload 🔐');
    // Backward-compatible 3-arg form
    expect(await decryptMessage(encrypted.ciphertext, encrypted.iv, imported)).toBe(
      'Top secret payload 🔐',
    );
  });

  it('fails decryption cleanly when ciphertext or key is invalid', async () => {
    const key1 = await generateGroupKey();
    const key2 = await generateGroupKey();
    const encrypted = await encryptMessage('Private', key1);

    await expect(decryptMessage(encrypted, key2)).rejects.toThrow();
  });
});
