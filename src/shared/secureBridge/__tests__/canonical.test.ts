import {
  concat,
  enc,
  fromBase64Url,
  os2ip,
  ProtocolViolationError,
  randomBytes,
  toBase64Url,
  u32be,
  u64be,
} from '../canonical';

/** 字节数组转十六进制 */
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('canonical 字节编码', () => {
  it('enc 使用 4 字节大端长度前缀', () => {
    expect(hex(enc('A'))).toBe('0000000141');
    expect(hex(enc(new Uint8Array([1, 2, 3])))).toBe('00000003010203');
    expect(hex(enc(''))).toBe('00000000');
  });

  it('enc 拒绝非 ASCII 字符串', () => {
    expect(() => enc('配对')).toThrow(ProtocolViolationError);
  });

  it('u32be 与 u64be 写入大端序并校验范围', () => {
    expect(hex(u32be(0x01020304))).toBe('01020304');
    expect(hex(u64be(1n))).toBe('0000000000000001');
    expect(hex(u64be(2 ** 32))).toBe('0000000100000000');
    expect(() => u32be(-1)).toThrow(ProtocolViolationError);
    expect(() => u32be(2 ** 32)).toThrow(ProtocolViolationError);
    expect(() => u64be(2n ** 64n)).toThrow(ProtocolViolationError);
  });

  it('os2ip 按大端解释字节串', () => {
    expect(os2ip(new Uint8Array([1, 0]))).toBe(256n);
    expect(os2ip(new Uint8Array([]))).toBe(0n);
  });

  it('concat 保持输入顺序', () => {
    expect(hex(concat(new Uint8Array([1]), new Uint8Array([2, 3])))).toBe('010203');
  });
});

describe('canonical base64url', () => {
  it('编码无填充', () => {
    const encoder = new TextEncoder();
    expect(toBase64Url(encoder.encode('f'))).toBe('Zg');
    expect(toBase64Url(encoder.encode('fo'))).toBe('Zm8');
    expect(toBase64Url(encoder.encode('foobar'))).toBe('Zm9vYmFy');
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
  });

  it('解码并往返一致', () => {
    expect(hex(fromBase64Url('Zm9vYmFy'))).toBe(hex(new TextEncoder().encode('foobar')));
    expect(hex(fromBase64Url('-_8'))).toBe('fbff');
    expect(toBase64Url(fromBase64Url('AQIDBA'))).toBe('AQIDBA');
  });

  it('拒绝填充、非法字符与非规范尾位', () => {
    expect(() => fromBase64Url('Zg==')).toThrow(ProtocolViolationError);
    expect(() => fromBase64Url('Zg+')).toThrow(ProtocolViolationError);
    expect(() => fromBase64Url('Zh')).toThrow(ProtocolViolationError);
    expect(() => fromBase64Url('A')).toThrow(ProtocolViolationError);
  });
});

describe('canonical 随机字节', () => {
  it('生成指定长度并包含非零熵', () => {
    const bytes = randomBytes(32);
    expect(bytes).toHaveLength(32);
    expect(bytes.some((byte) => byte !== 0)).toBe(true);
    expect(randomBytes(0)).toHaveLength(0);
  });
});
