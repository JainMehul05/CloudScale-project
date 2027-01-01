import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt);

const deriveV1Key = async (password: string): Promise<Buffer> => {
  const salt = Buffer.from('cloudscale-salt-v1', 'utf8');
  return (await scryptAsync(password, salt, 32)) as Buffer;
};

let cachedV1Key: Buffer | null = null;
let cachedV1Password: string | null = null;

const TEMPLATE_KEY_PATTERN =
  /^(?:your[-_ ]|change[-_ ]?(?:me|this)|replace[-_ ]?(?:me|this)|example[-_ ]|placeholder|generate[-_ ]|default[-_ ]|insecure[-_ ])|change[-_ ]?in[-_ ]?production$/i;

const getPassword = (): string => {
  const password = process.env.ENV_ENCRYPTION_KEY;
  const trimmed = typeof password === 'string' ? password.trim() : '';
  if (!trimmed) throw new Error('ENV_ENCRYPTION_KEY is required');
  if (trimmed.length < 32) {
    throw new Error('ENV_ENCRYPTION_KEY must be at least 32 characters');
  }
  if (TEMPLATE_KEY_PATTERN.test(trimmed) || /^(.)\1+$/.test(trimmed)) {
    throw new Error('ENV_ENCRYPTION_KEY must not use a template or placeholder value');
  }
  return password!;
};

const getV1Key = async (): Promise<Buffer> => {
  const password = getPassword();
  if (!cachedV1Key || cachedV1Password !== password) {
    cachedV1Key = await deriveV1Key(password);
    cachedV1Password = password;
  }
  return cachedV1Key;
};

export interface EncryptedData {
  v?: 2;
  salt?: string;
  iv: string;
  tag: string;
  data: string;
}

export const encrypt = async (plaintext: string): Promise<EncryptedData> => {
  const salt = randomBytes(16);
  const key = (await scryptAsync(getPassword(), salt, 32)) as Buffer;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 2,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
};

export const decrypt = async (encryptedData: EncryptedData): Promise<string> => {
  const key =
    encryptedData.v === 2 && typeof encryptedData.salt === 'string' && encryptedData.salt.length > 0
      ? ((await scryptAsync(getPassword(), Buffer.from(encryptedData.salt, 'base64'), 32)) as Buffer)
      : await getV1Key();
  const iv = Buffer.from(encryptedData.iv, 'base64');
  const tag = Buffer.from(encryptedData.tag, 'base64');
  const data = Buffer.from(encryptedData.data, 'base64');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
};

export const serializeEncrypted = (encrypted: EncryptedData): string => {
  return JSON.stringify(encrypted);
};

export const deserializeEncrypted = (serialized: string): EncryptedData => {
  return JSON.parse(serialized);
};

export const decryptEnvVarsForDeployment = async (envVars: Array<{ key: string; valueEncrypted: string }>): Promise<Record<string, string>> => {
  if (envVars.length > 0) getPassword();
  const result: Record<string, string> = {};
  for (const env of envVars) {
    if (env.valueEncrypted) {
      try {
        const decryptedData = deserializeEncrypted(env.valueEncrypted);
        result[env.key] = await decrypt(decryptedData);
      } catch {
        // Skip invalid encrypted values
      }
    }
  }
  return result;
};