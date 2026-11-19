(function (global) {
  'use strict';

  /** MBP1 帧魔数 */
  var MAGIC = new Uint8Array([0x4d, 0x42, 0x50, 0x31]);

  /** 头部与随机数字节数 */
  var HEADER_BYTES = 36;
  var NONCE_BYTES = 12;

  /** 默认允许时钟偏移 */
  var DEFAULT_SKEW_MS = 120000;

  /**
   * 编码 UTF-8 字符串
   * @param {string} value 文本
   * @returns {Uint8Array} 字节
   */
  function utf8(value) {
    return new TextEncoder().encode(value);
  }

  /**
   * 复制为独立 ArrayBuffer
   * @param {Uint8Array} bytes 字节
   * @returns {ArrayBuffer} 缓冲区
   */
  function toArrayBuffer(bytes) {
    var copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    return copy.buffer;
  }

  /**
   * 拼接字节数组
   * @param {Uint8Array} left 左侧
   * @param {Uint8Array} right 右侧
   * @returns {Uint8Array} 结果
   */
  function concat(left, right) {
    var out = new Uint8Array(left.length + right.length);
    out.set(left, 0);
    out.set(right, left.length);
    return out;
  }

  /**
   * 计算 SHA-256 摘要
   * @param {Uint8Array} bytes 输入
   * @returns {Promise<Uint8Array>} 摘要
   */
  async function sha256(bytes) {
    var digest = await global.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
    return new Uint8Array(digest);
  }

  /**
   * 导入 AES-GCM 密钥
   * @param {Uint8Array} raw 原始密钥
   * @returns {Promise<CryptoKey>} 密钥
   */
  function importKey(raw) {
    return global.crypto.subtle.importKey(
      'raw',
      toArrayBuffer(raw),
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  /**
   * 写入 8 字节大端整数
   * @param {DataView} view 视图
   * @param {number} offset 偏移
   * @param {number} value 数值
   */
  function writeU64(view, offset, value) {
    view.setBigUint64(offset, BigInt(value), false);
  }

  /**
   * 读取 8 字节大端整数
   * @param {DataView} view 视图
   * @param {number} offset 偏移
   * @returns {number} 数值
   */
  function readU64(view, offset) {
    return Number(view.getBigUint64(offset, false));
  }

  /** MBP1 加密器 */
  function Sealer(options) {
    if (!options.key || options.key.length !== 32) {
      throw new Error('mbp1 key must be 32 bytes');
    }
    this.key = new Uint8Array(options.key);
    this.direction = options.direction;
    this.clientId = options.clientId;
    this.epoch = options.epoch || 1;
    this.maxFrames = options.maxFrames || 16777216;
    this.seq = 0;
    this.keyPromise = null;
  }

  /** 已封装帧数 */
  Object.defineProperty(Sealer.prototype, 'frameCount', {
    get: function () {
      return this.seq;
    },
  });

  /**
   * 封装一帧明文
   * @param {Uint8Array} plaintext 明文
   * @returns {Promise<Uint8Array>} MBP1 帧
   */
  Sealer.prototype.seal = async function (plaintext) {
    if (this.seq >= this.maxFrames) {
      throw new Error('mbp1 outbound frame limit reached');
    }
    if (plaintext.length > 1048576) {
      throw new Error('mbp1 plaintext exceeds frame limit');
    }
    if (!this.keyPromise) {
      this.keyPromise = importKey(this.key);
    }
    var header = new Uint8Array(HEADER_BYTES);
    header.set(MAGIC, 0);
    var view = new DataView(header.buffer);
    view.setUint8(4, 1);
    view.setUint8(5, this.direction);
    view.setUint16(6, this.epoch, false);
    writeU64(view, 8, this.seq);
    writeU64(view, 16, Date.now());
    var nonce = new Uint8Array(NONCE_BYTES);
    global.crypto.getRandomValues(nonce);
    header.set(nonce, 24);
    var digest = await sha256(utf8(this.clientId));
    var encrypted = await global.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(concat(header, digest)),
        tagLength: 128,
      },
      await this.keyPromise,
      toArrayBuffer(plaintext),
    );
    this.seq += 1;
    return concat(header, new Uint8Array(encrypted));
  };

  /** MBP1 解密器 */
  function Opener(options) {
    if (!options.key || options.key.length !== 32) {
      throw new Error('mbp1 key must be 32 bytes');
    }
    this.key = new Uint8Array(options.key);
    this.direction = options.direction;
    this.clientId = options.clientId;
    this.epoch = options.epoch || 1;
    this.maxFrames = options.maxFrames || 16777216;
    this.maxClockSkewMs = options.maxClockSkewMs || DEFAULT_SKEW_MS;
    this.seq = 0;
    this.keyPromise = null;
  }

  /** 已打开帧数 */
  Object.defineProperty(Opener.prototype, 'frameCount', {
    get: function () {
      return this.seq;
    },
  });

  /**
   * 打开并校验一帧
   * @param {Uint8Array} frame MBP1 帧
   * @returns {Promise<Uint8Array>} 明文
   */
  Opener.prototype.open = async function (frame) {
    if (frame.length < HEADER_BYTES + 16) {
      throw new Error('mbp1 frame is too short');
    }
    if (this.seq >= this.maxFrames) {
      throw new Error('mbp1 inbound frame limit reached');
    }
    for (var index = 0; index < 4; index += 1) {
      if (frame[index] !== MAGIC[index]) {
        throw new Error('mbp1 magic mismatch');
      }
    }
    var view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    if (view.getUint8(4) !== 1) {
      throw new Error('mbp1 version mismatch');
    }
    if (view.getUint8(5) !== this.direction) {
      throw new Error('mbp1 direction mismatch');
    }
    if (view.getUint16(6, false) !== this.epoch) {
      throw new Error('mbp1 epoch mismatch');
    }
    if (readU64(view, 8) !== this.seq) {
      throw new Error('mbp1 sequence mismatch');
    }
    if (Math.abs(Date.now() - readU64(view, 16)) > this.maxClockSkewMs) {
      throw new Error('mbp1 timestamp outside allowed window');
    }
    if (!this.keyPromise) {
      this.keyPromise = importKey(this.key);
    }
    var header = frame.subarray(0, HEADER_BYTES);
    var digest = await sha256(utf8(this.clientId));
    var plaintext;
    try {
      plaintext = await global.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(frame.subarray(24, HEADER_BYTES)),
          additionalData: toArrayBuffer(concat(header, digest)),
          tagLength: 128,
        },
        await this.keyPromise,
        toArrayBuffer(frame.subarray(HEADER_BYTES)),
      );
    } catch {
      throw new Error('mbp1 authentication failed');
    }
    this.seq += 1;
    return new Uint8Array(plaintext);
  };

  global.YunaMbp1 = {
    createSealer: function (options) {
      return new Sealer(options);
    },
    createOpener: function (options) {
      return new Opener(options);
    },
  };
})(globalThis);
