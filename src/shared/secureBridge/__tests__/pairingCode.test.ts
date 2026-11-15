import {
  CROCKFORD_ALPHABET,
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode,
} from '../pairingCode';
import { ProtocolViolationError } from '../canonical';

describe('配对码生成', () => {
  it('把 40 位熵按 5 位一组映射到字母表', () => {
    expect(generatePairingCode(new Uint8Array(5))).toBe('00000000');
    expect(generatePairingCode(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff]))).toBe(
      'ZZZZZZZZ',
    );
    expect(generatePairingCode(new Uint8Array([0, 0, 0, 0, 1]))).toBe('00000001');
    expect(generatePairingCode(new Uint8Array([1, 2, 3, 4, 5]))).toBe('04106105');
    expect(CROCKFORD_ALPHABET).toHaveLength(32);
  });

  it('要求恰好 5 字节熵', () => {
    expect(() => generatePairingCode(new Uint8Array(4))).toThrow(
      ProtocolViolationError,
    );
    expect(() => generatePairingCode(new Uint8Array(6))).toThrow(
      ProtocolViolationError,
    );
  });
});

describe('配对码显示与归一化', () => {
  it('显示为 XXXX-XXXX', () => {
    expect(formatPairingCode('ABCD2345')).toBe('ABCD-2345');
  });

  it('去除连字符与空格并大写', () => {
    expect(normalizePairingCode('abcd-2345')).toBe('ABCD2345');
    expect(normalizePairingCode(' ab cd 23 45 ')).toBe('ABCD2345');
  });

  it('把易混字符 O/I/L 映射为 0/1/1', () => {
    expect(normalizePairingCode('OI-L-23456')).toBe('01123456');
    expect(normalizePairingCode('IIII-IIII')).toBe('11111111');
    expect(normalizePairingCode('OOOO-OOOO')).toBe('00000000');
  });

  it('长度或字符不合法时返回 null', () => {
    expect(normalizePairingCode('ABC')).toBeNull();
    expect(normalizePairingCode('ABCD-23456')).toBeNull();
    expect(normalizePairingCode('ABCD-U234')).toBeNull();
  });
});
