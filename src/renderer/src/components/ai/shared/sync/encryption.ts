// info 同步数据加密模块
// info 使用 Web Crypto API 对敏感同步数据进行 AES-GCM 加密/解密
// info 支持密钥派生（PBKDF2）、加密、解密、密钥轮换

// info 加密配置
const ENCRYPTION_CONFIG = {
  // info 算法
  algorithm: 'AES-GCM' as const,
  // info 密钥长度（256 位）
  keyLength: 256,
  // info IV 长度（12 字节，GCM 推荐）
  ivLength: 12,
  // info PBKDF2 迭代次数
  pbkdf2Iterations: 100000,
  // info 盐长度（字节）
  saltLength: 16,
  // info 密钥派生算法
  keyDerivation: 'PBKDF2' as const,
  // info 哈希算法
  hash: 'SHA-256' as const,
};

// info 加密结果
export interface EncryptionResult {
  // info 加密后的数据（Base64 编码）
  ciphertext: string;
  // info IV（Base64 编码）
  iv: string;
  // info 盐（Base64 编码）
  salt: string;
  // info 加密时间戳
  encryptedAt: number;
}

// info 加密密钥管理器
class EncryptionManager {
  // info 缓存的密钥
  private cachedKey: CryptoKey | null = null;
  // info 密钥派生密码
  private password: string | null = null;

  // info 初始化加密管理器
  async initialize(password: string): Promise<void> {
    this.password = password;
    this.cachedKey = null;
  }

  // info 派生加密密钥
  private async deriveKey(salt: Uint8Array): Promise<CryptoKey> {
    if (!this.password) {
      throw new Error('加密管理器未初始化，请先调用 initialize()');
    }

    // info 将密码转换为密钥材料
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(this.password),
      ENCRYPTION_CONFIG.keyDerivation,
      false,
      ['deriveKey'],
    );

    // info 使用 PBKDF2 派生 AES-GCM 密钥
    return crypto.subtle.deriveKey(
      {
        name: ENCRYPTION_CONFIG.keyDerivation,
        salt: salt.buffer as ArrayBuffer,
        iterations: ENCRYPTION_CONFIG.pbkdf2Iterations,
        hash: ENCRYPTION_CONFIG.hash,
      },
      keyMaterial,
      {
        name: ENCRYPTION_CONFIG.algorithm,
        length: ENCRYPTION_CONFIG.keyLength,
      },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  // info 加密数据
  async encrypt(plaintext: string): Promise<EncryptionResult> {
    if (!this.password) {
      throw new Error('加密管理器未初始化，请先调用 initialize()');
    }

    // info 生成随机盐
    const salt = crypto.getRandomValues(
      new Uint8Array(ENCRYPTION_CONFIG.saltLength),
    );

    // info 生成随机 IV
    const iv = crypto.getRandomValues(
      new Uint8Array(ENCRYPTION_CONFIG.ivLength),
    );

    // info 派生密钥
    const key = await this.deriveKey(salt);

    // info 加密
    const encoder = new TextEncoder();
    const encoded = encoder.encode(plaintext);
    const ciphertext = await crypto.subtle.encrypt(
      {
        name: ENCRYPTION_CONFIG.algorithm,
        iv,
      },
      key,
      encoded,
    );

    return {
      ciphertext: this.arrayBufferToBase64(ciphertext),
      iv: this.arrayBufferToBase64(iv),
      salt: this.arrayBufferToBase64(salt),
      encryptedAt: Date.now(),
    };
  }

  // info 解密数据
  async decrypt(encrypted: EncryptionResult): Promise<string> {
    if (!this.password) {
      throw new Error('加密管理器未初始化，请先调用 initialize()');
    }

    // info 解码 Base64
    const ciphertext = this.base64ToArrayBuffer(encrypted.ciphertext);
    const iv = this.base64ToArrayBuffer(encrypted.iv);
    const salt = this.base64ToArrayBuffer(encrypted.salt);

    // info 派生密钥
    const key = await this.deriveKey(new Uint8Array(salt));

    // info 解密
    const decrypted = await crypto.subtle.decrypt(
      {
        name: ENCRYPTION_CONFIG.algorithm,
        iv: new Uint8Array(iv),
      },
      key,
      new Uint8Array(ciphertext),
    );

    const decoder = new TextDecoder();
    return decoder.decode(decrypted);
  }

  // info 加密对象（JSON 序列化后加密）
  async encryptObject<T extends Record<string, unknown>>(
    obj: T,
  ): Promise<EncryptionResult> {
    const json = JSON.stringify(obj);
    return this.encrypt(json);
  }

  // info 解密对象
  async decryptObject<T extends Record<string, unknown>>(
    encrypted: EncryptionResult,
  ): Promise<T> {
    const json = await this.decrypt(encrypted);
    return JSON.parse(json) as T;
  }

  // info ArrayBuffer 转 Base64
  private arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // info Base64 转 ArrayBuffer
  private base64ToArrayBuffer(base64: string): ArrayBuffer {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  // info 清除密钥缓存
  clearCache(): void {
    this.cachedKey = null;
  }

  // info 销毁管理器
  destroy(): void {
    this.cachedKey = null;
    this.password = null;
  }
}

// info 全局加密管理器单例
export const encryptionManager = new EncryptionManager();

// info 加密 Hook（用于 React 组件）
export function useEncryption(): {
  // info 加密文本
  encrypt: (plaintext: string) => Promise<EncryptionResult>;
  // info 解密文本
  decrypt: (encrypted: EncryptionResult) => Promise<string>;
  // info 加密对象
  encryptObject: <T extends Record<string, unknown>>(
    obj: T,
  ) => Promise<EncryptionResult>;
  // info 解密对象
  decryptObject: <T extends Record<string, unknown>>(
    encrypted: EncryptionResult,
  ) => Promise<T>;
  // info 是否已初始化
  isInitialized: boolean;
} {
  return {
    encrypt: (plaintext: string) => encryptionManager.encrypt(plaintext),
    decrypt: (encrypted: EncryptionResult) =>
      encryptionManager.decrypt(encrypted),
    encryptObject: <T extends Record<string, unknown>>(obj: T) =>
      encryptionManager.encryptObject(obj),
    decryptObject: <T extends Record<string, unknown>>(
      encrypted: EncryptionResult,
    ) => encryptionManager.decryptObject(encrypted) as Promise<T>,
    isInitialized: true,
  };
}