/**
 * Key Vault：用户自带密钥的加密存取（AES-256-GCM）
 *
 * 约束：
 * - 明文密钥只允许在服务端内存中出现，接口层永不返回；
 * - 主密钥优先取 STUDIO_MASTER_KEY（32 字节，支持 hex/base64/明文），
 *   未配置时用 JWT_SECRET 派生，保证开发环境可用并打印告警。
 */
const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';

let cachedKey = null;

function resolveMasterKey() {
  if (cachedKey) return cachedKey;

  const raw = process.env.STUDIO_MASTER_KEY || '';
  if (raw) {
    // 允许 64 位 hex / base64 / 32 位明文
    let buf = null;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      buf = Buffer.from(raw, 'hex');
    } else {
      const b64 = Buffer.from(raw, 'base64');
      buf = b64.length === 32 ? b64 : Buffer.from(raw, 'utf8');
    }
    if (buf.length === 32) {
      cachedKey = buf;
      return cachedKey;
    }
    console.warn('[KeyVault] STUDIO_MASTER_KEY 长度不是 32 字节，已回退到 JWT_SECRET 派生');
  }

  const seed = process.env.JWT_SECRET || 'kbitai-studio-dev-secret';
  cachedKey = crypto.scryptSync(seed, 'kbitai-studio-keyvault-v1', 32);
  if (!process.env.STUDIO_MASTER_KEY) {
    console.warn('[KeyVault] 未配置 STUDIO_MASTER_KEY，当前使用 JWT_SECRET 派生密钥（生产环境请显式配置）');
  }
  return cachedKey;
}

/** 加密密钥，返回密文三段 */
function encrypt(plain) {
  if (typeof plain !== 'string' || !plain.trim()) {
    throw new Error('EMPTY_SECRET');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, resolveMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain.trim(), 'utf8'), cipher.final()]);
  return {
    cipher: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64')
  };
}

/** 解密密钥；失败抛错，不返回任何中间态 */
function decrypt({ cipher, iv, tag }) {
  const decipher = crypto.createDecipheriv(ALGORITHM, resolveMasterKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(cipher, 'base64')), decipher.final()]);
  return plain.toString('utf8');
}

/** 生成掩码提示：保留前 3 位与后 4 位 */
function maskHint(plain) {
  const value = String(plain || '').trim();
  if (value.length <= 8) return '****';
  return `${value.slice(0, 3)}****${value.slice(-4)}`;
}

module.exports = { encrypt, decrypt, maskHint };
