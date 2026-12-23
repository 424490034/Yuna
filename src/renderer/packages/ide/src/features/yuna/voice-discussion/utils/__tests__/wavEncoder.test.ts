/**
 * wavEncoder 测试：16k mono 16bit PCM WAV 头字段与样本编码。
 */

import { encodePcmToWavBase64 } from '../../../../../../../agent-chat/src/voice-discussion/utils/wavEncoder';

/** base64 → 字节（测试解码用） */
function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** 小端读取 u16 */
function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

/** 小端读取 u32 */
function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/** 小端读取 i16 */
function readI16(bytes: Uint8Array, offset: number): number {
  const raw = bytes[offset] | (bytes[offset + 1] << 8);
  return raw >= 0x8000 ? raw - 0x10000 : raw;
}

/** 取 4 字节 ASCII 标记 */
function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

describe('encodePcmToWavBase64', () => {
  it('头字段正确（RIFF/WAVE/16k/mono/16bit/数据长度）', () => {
    const pcm = new Float32Array(16);
    const bytes = decodeBase64(encodePcmToWavBase64(pcm, 16000));
    expect(readTag(bytes, 0)).toBe('RIFF');
    expect(readU32(bytes, 4)).toBe(36 + 16 * 2);
    expect(readTag(bytes, 8)).toBe('WAVE');
    expect(readTag(bytes, 12)).toBe('fmt ');
    expect(readU32(bytes, 16)).toBe(16);
    expect(readU16(bytes, 20)).toBe(1);
    expect(readU16(bytes, 22)).toBe(1);
    expect(readU32(bytes, 24)).toBe(16000);
    expect(readU32(bytes, 28)).toBe(32000);
    expect(readU16(bytes, 32)).toBe(2);
    expect(readU16(bytes, 34)).toBe(16);
    expect(readTag(bytes, 36)).toBe('data');
    expect(readU32(bytes, 40)).toBe(16 * 2);
    expect(bytes.length).toBe(44 + 16 * 2);
  });

  it('样本按 16bit 有符号小端编码且钳制到 [-1, 1]', () => {
    const pcm = new Float32Array([0, 0.5, -1, 1, 1.5, -1.5]);
    const bytes = decodeBase64(encodePcmToWavBase64(pcm, 16000));
    expect(readI16(bytes, 44)).toBe(0);
    expect(readI16(bytes, 46)).toBe(16384);
    expect(readI16(bytes, 48)).toBe(-32768);
    expect(readI16(bytes, 50)).toBe(32767);
    expect(readI16(bytes, 52)).toBe(32767);
    expect(readI16(bytes, 54)).toBe(-32768);
  });
});
