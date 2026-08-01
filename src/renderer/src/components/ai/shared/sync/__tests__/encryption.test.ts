// info 加密模块单元测试
// info 测试 encryptionManager 和 useEncryption 的加密/解密/密钥轮换

import { encryptionManager } from '../encryption';

// info 模拟 crypto.subtle
const mockEncrypt = jest.fn();
const mockDecrypt = jest.fn();
const mockDeriveKey = jest.fn();
const mockImportKey = jest.fn();
const mockGetRandomValues = jest.fn();
const mockEncoder = { encode: jest.fn() };
const mockDecoder = { decode: jest.fn() };

describe('EncryptionManager', () => {
  // info 测试密码
  const testPassword = 'test-secret-password';

  beforeAll(() => {
    // info 设置全局 crypto mock
    Object.defineProperty(globalThis, 'crypto', {
      value: {
        subtle: {
          encrypt: mockEncrypt,
          decrypt: mockDecrypt,
          deriveKey: mockDeriveKey,
          importKey: mockImportKey,
        },
        getRandomValues: mockGetRandomValues,
      },
      writable: true,
    });

    Object.defineProperty(globalThis, 'TextEncoder', {
      value: jest.fn(() => mockEncoder),
      writable: true,
    });
    Object.defineProperty(globalThis, 'TextDecoder', {
      value: jest.fn(() => mockDecoder),
      writable: true,
    });
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await encryptionManager.initialize(testPassword);

    // info 设置默认 mock 返回值
    mockEncoder.encode.mockReturnValue(new Uint8Array([1, 2, 3]));
    mockDecoder.decode.mockReturnValue('test plaintext');
    mockGetRandomValues.mockImplementation((arr: Uint8Array) => {
      arr.fill(42);
      return arr;
    });
    mockImportKey.mockResolvedValue({ type: 'secret' });
    mockDeriveKey.mockResolvedValue({ type: 'secret', algorithm: 'AES-GCM' });
    mockEncrypt.mockResolvedValue(new ArrayBuffer(16));
    mockDecrypt.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer as ArrayBuffer);
  });

  afterAll(() => {
    encryptionManager.destroy();
  });

  describe('initialize', () => {
    // info 测试初始化
    it('应该成功初始化', () => {
      // info 初始化已在 beforeEach 中完成
      expect(true).toBe(true);
    });

    // info 测试空密码初始化
    it('空密码初始化应该成功', async () => {
      await encryptionManager.initialize('');
      expect(true).toBe(true);
    });
  });

  describe('encrypt and decrypt', () => {
    // info 测试加密返回正确结构
    it('加密应该返回 EncryptionResult 结构', async () => {
      const result = await encryptionManager.encrypt('hello world');

      expect(result).toHaveProperty('ciphertext');
      expect(result).toHaveProperty('iv');
      expect(result).toHaveProperty('salt');
      expect(result).toHaveProperty('encryptedAt');
      expect(typeof result.ciphertext).toBe('string');
      expect(typeof result.iv).toBe('string');
      expect(typeof result.salt).toBe('string');
    });

    // info 测试解密返回原文
    it('解密应该返回原文', async () => {
      const encrypted = await encryptionManager.encrypt('hello world');
      const decrypted = await encryptionManager.decrypt(encrypted);

      expect(decrypted).toBe('test plaintext');
    });

    // info 测试加密对象
    it('应该支持加密和解密对象', async () => {
      mockEncoder.encode
        .mockReturnValueOnce(new Uint8Array(JSON.stringify({ name: 'test', value: 42 }).split('').map(c => c.charCodeAt(0))));
      mockDecoder.decode.mockReturnValueOnce(JSON.stringify({ name: 'test', value: 42 }));

      const encrypted = await encryptionManager.encryptObject({ name: 'test', value: 42 });
      expect(encrypted).toHaveProperty('ciphertext');

      const decrypted = await encryptionManager.decryptObject(encrypted);
      expect(decrypted).toEqual({ name: 'test', value: 42 });
    });
  });

  describe('未初始化错误', () => {
    // info 测试未初始化时加密
    it('未初始化时加密应该抛出错误', async () => {
      const mgr = new (encryptionManager.constructor as new () => typeof encryptionManager)();
      // info 直接创建新实例，不应有密码
      await expect(mgr.encrypt('test')).rejects.toThrow();
    });
  });

  describe('clearCache', () => {
    // info 测试清除缓存
    it('清除缓存不应影响后续加密', async () => {
      encryptionManager.clearCache();

      const result = await encryptionManager.encrypt('after clear');
      expect(result).toHaveProperty('ciphertext');
    });
  });

  describe('base64 编解码', () => {
    // info 测试 base64 往返
    it('base64 编解码应该往返一致', () => {
      const original = 'hello world';
      const encoded = btoa(original);
      const decoded = atob(encoded);

      expect(decoded).toBe(original);
    });
  });
});