import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { encrypt, decrypt, serializeEncrypted, deserializeEncrypted, decryptEnvVarsForDeployment } from '../encryption';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Encryption Utilities', () => {
  const testValue = 'test-secret-value-123';
  let encryptedData: Awaited<ReturnType<typeof encrypt>>;

  beforeAll(async () => {
    encryptedData = await encrypt(testValue);
  });

  it('should encrypt a value with v2 per-record salt', async () => {
    expect(encryptedData.v).toBe(2);
    expect(typeof encryptedData.salt).toBe('string');
    expect(Buffer.from(encryptedData.salt!, 'base64').length).toBe(16);
    expect(encryptedData).toHaveProperty('iv');
    expect(encryptedData).toHaveProperty('tag');
    expect(encryptedData).toHaveProperty('data');
    expect(typeof encryptedData.iv).toBe('string');
    expect(typeof encryptedData.tag).toBe('string');
    expect(typeof encryptedData.data).toBe('string');
  });

  it('should decrypt legacy v1 payloads encrypted with cloudscale-salt-v1', async () => {
    const { createCipheriv, randomBytes, scryptSync } = await import('node:crypto');
    const key = scryptSync(process.env.ENV_ENCRYPTION_KEY!, Buffer.from('cloudscale-salt-v1', 'utf8'), 32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(testValue, 'utf8'), cipher.final()]);
    const legacy = { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
    expect(await decrypt(legacy)).toBe(testValue);
  });

  it('should decrypt the encrypted value correctly', async () => {
    const decrypted = await decrypt(encryptedData);
    expect(decrypted).toBe(testValue);
  });

  it('should serialize and deserialize correctly', () => {
    const serialized = serializeEncrypted(encryptedData);
    expect(typeof serialized).toBe('string');

    const deserialized = deserializeEncrypted(serialized);
    expect(deserialized).toEqual(encryptedData);
  });

  it('should produce different ciphertext for same plaintext (IV randomness)', async () => {
    const encrypted1 = await encrypt(testValue);
    const encrypted2 = await encrypt(testValue);
    expect(encrypted1.iv).not.toBe(encrypted2.iv);
    expect(encrypted1.data).not.toBe(encrypted2.data);
  });

  it('should fail to decrypt with wrong key', async () => {
    const wrongKeyData = { ...encryptedData, data: Buffer.from('wrong').toString('base64') };
    await expect(decrypt(wrongKeyData)).rejects.toThrow();
  });

  it('rejects missing, short, repetitive, and template encryption keys without echoing values', async () => {
    const badKeys = [
      '',
      '   ',
      'too-short-key',
      'a'.repeat(31),
      `   ${'a'.repeat(16)}   `,
      'x'.repeat(48),
      'your-encryption-key-must-be-32-chars-minimum-change-in-production',
      `replace-me-${'z'.repeat(40)}`,
      `change-this-${'k'.repeat(40)}`,
      `example-secret-${'m'.repeat(40)}`,
      `placeholder-${'n'.repeat(40)}`,
      `default-key-${'p'.repeat(40)}`,
      `generate-key-${'q'.repeat(40)}`,
      `insecure-key-${'r'.repeat(40)}`,
      `${'w'.repeat(40)}-change-in-production`,
    ];
    for (const candidate of badKeys) {
      vi.stubEnv('ENV_ENCRYPTION_KEY', candidate);
      const errEncrypt = await encrypt(testValue).catch((e: Error) => e);
      expect(errEncrypt).toBeInstanceOf(Error);
      if (candidate.trim()) expect((errEncrypt as Error).message).not.toContain(candidate.trim());
      await expect(decrypt(encryptedData)).rejects.toThrow(/ENV_ENCRYPTION_KEY/);
      await expect(
        decryptEnvVarsForDeployment([{ key: 'SAMPLE', valueEncrypted: serializeEncrypted(encryptedData) }])
      ).rejects.toThrow(/ENV_ENCRYPTION_KEY/);
    }
  });

  it('accepts an exact 32-character non-template key and preserves v1/v2 round-trip compatibility', async () => {
    const exactKey = 'K7mP2qR9vX4nB6wL8cT1yF3hJ5dS0aZ!';
    expect(exactKey.length).toBe(32);
    vi.stubEnv('ENV_ENCRYPTION_KEY', exactKey);
    const v2 = await encrypt(testValue);
    expect(await decrypt(v2)).toBe(testValue);
    const out = await decryptEnvVarsForDeployment([{ key: 'TOKEN_NAME', valueEncrypted: serializeEncrypted(v2) }]);
    expect(out).toEqual({ TOKEN_NAME: testValue });
  });
});