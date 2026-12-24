/**
 * 16k mono 16bit PCM WAV 编码：Float32Array PCM → 标准 WAV 文件 base64。
 *
 * 上行 STT 接口约定 16k mono PCM WAV 容器（主进程转写入口按此格式解析）。
 */

/** WAV 标准头长度（字节） */
const WAV_HEADER_BYTES = 44;

/** Float32 PCM → base64 WAV（16bit 有符号小端，样本钳制到 [-1, 1]） */
export function encodePcmToWavBase64(pcm: Float32Array, sampleRate: number): string {
  const bytes = encodePcmToWavBytes(pcm, sampleRate);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Float32 PCM → WAV 字节（导出供测试与潜在二进制上行复用） */
export function encodePcmToWavBytes(pcm: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = pcm.length * 2;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  const writeTag = (offset: number, tag: string): void => {
    for (let i = 0; i < 4; i += 1) {
      view.setUint8(offset + i, tag.charCodeAt(i));
    }
  };
  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, pcm[i]));
    const scaled = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(44 + i * 2, Math.round(scaled), true);
  }
  return new Uint8Array(buffer);
}
