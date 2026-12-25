// Sao lưu tự động (0.76.0): the backup file sent to Telegram is encrypted with its own password (Mật khẩu sao lưu),
// so the file alone, forwarded or leaked from the chat, shows nothing. AES-256-GCM over the gzipped JSON; the key comes
// from the password with PBKDF2-SHA256. The server keeps only the derived key (to encrypt every night without the
// password); restoring asks for the password. The PHP build (business.php) writes and reads the same envelope.
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

export const BACKUP_ENC_FORMAT = 'family-encrypted-backup';
export const BACKUP_ITERATIONS = 310000;
const MAX_ITERATIONS = 2000000, MAX_PLAIN = 200 * 1024 * 1024;

export const backupPasswordOk = password => typeof password === 'string' && [...password].length >= 8 && password.length <= 256;
export function backupKey(password, salt, iterations = BACKUP_ITERATIONS) {
  return pbkdf2Sync(Buffer.from(String(password), 'utf8'), salt, iterations, 32, 'sha256');
}
export function sealBackup(data, key, salt, iterations = BACKUP_ITERATIONS) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(data), 'utf8'))), cipher.final(), cipher.getAuthTag()]);
  return { format: BACKUP_ENC_FORMAT, version: 1, created_at: new Date().toISOString(), kdf: 'PBKDF2-SHA256', iterations, salt: Buffer.from(salt).toString('base64'),
    cipher: 'AES-256-GCM', compression: 'gzip', iv: iv.toString('base64'), data: body.toString('base64') };
}
export const isSealedBackup = value => !!value && typeof value === 'object' && value.format === BACKUP_ENC_FORMAT;
export function openBackup(envelope, password, fail) {
  const b64 = value => typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? Buffer.from(value, 'base64') : null;
  const salt = b64(envelope?.salt), iv = b64(envelope?.iv), body = b64(envelope?.data), iterations = envelope?.iterations;
  if (envelope?.version !== 1 || envelope.kdf !== 'PBKDF2-SHA256' || envelope.cipher !== 'AES-256-GCM' || envelope.compression !== 'gzip' || !salt || salt.length < 16 || !iv || iv.length !== 12 || !body || body.length < 17
    || !Number.isSafeInteger(iterations) || iterations < 100000 || iterations > MAX_ITERATIONS) fail('File sao lưu mã hóa không hợp lệ.');
  if (typeof password !== 'string' || !password) fail('File này đã mã hóa: nhập mật khẩu sao lưu.');
  let plain;
  try {
    const decipher = createDecipheriv('aes-256-gcm', backupKey(password, salt, iterations), iv); decipher.setAuthTag(body.subarray(-16));
    plain = Buffer.concat([decipher.update(body.subarray(0, -16)), decipher.final()]);
  } catch { fail('Mật khẩu sao lưu không đúng, hoặc file bị hỏng.'); }
  try { return JSON.parse(gunzipSync(plain, { maxOutputLength: MAX_PLAIN }).toString('utf8')); }
  catch { fail('File sao lưu mã hóa bị hỏng.'); }
}
