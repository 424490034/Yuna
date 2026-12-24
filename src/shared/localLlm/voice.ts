/**
 * 语音输入 / 朗读：设置、可下载的模型与纯函数（转写清理、可朗读文本、分段、WAV 编码）。
 */

// 语音设置
export interface VoiceSettings {
  // whisper-server(.exe)；'' = 应用下载的那份
  whisperServer: string;
  // whisper.cpp 模型（.bin）；'' = 应用下载的那份
  whisperModel: string;
  // 'auto' 或语言代码 如 en / de
  language: string;
  // 让 whisper.cpp 用 GPU（关：只用 CPU）
  whisperGpu: boolean;
  // OuteTTS 模型（.gguf）；'' = 下载的那份
  ttsModel: string;
  // WavTokenizer（.gguf）；'' = 下载的那份
  ttsVocoder: string;
  // 朗读的 GPU 层数（0 = CPU）
  ttsGpuLayers: number;
  // 每条新的聊天回复完成后自动朗读
  autoRead: boolean;
}

// 默认语音设置
export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  whisperServer: '',
  whisperModel: '',
  language: 'auto',
  whisperGpu: false,
  ttsModel: '',
  ttsVocoder: '',
  ttsGpuLayers: 99,
  autoRead: false,
};

// 可下载的语音识别模型
export const WHISPER_MODELS = [
  { file: 'ggml-base.en-q8_0.bin', size: 81_781_811, label: 'Base, English only (fast, 82 MB)' },
  { file: 'ggml-base-q8_0.bin', size: 81_768_585, label: 'Base, any language (fast, 82 MB)' },
  { file: 'ggml-small.en-q8_0.bin', size: 264_477_561, label: 'Small, English only (better, 264 MB)' },
  { file: 'ggml-small-q8_0.bin', size: 264_464_607, label: 'Small, any language (better, 264 MB)' },
  {
    file: 'ggml-large-v3-turbo-q5_0.bin',
    size: 574_041_195,
    label: 'Large v3 turbo (best, 574 MB; slow on the CPU)',
  },
] as const;
export const WHISPER_REPO = 'ggerganov/whisper.cpp';

// 可下载的朗读模型
export const TTS_FILES = {
  model: {
    repo: 'ggml-org/Soprano-1.1-80M-GGUF',
    file: 'Soprano-1.1-80M-Q8_0.gguf',
    size: 84_921_216,
  },
  // 键名沿用 vocoder 以兼容既有设置字段，内容为 Soprano 的多模态投影 mmproj
  vocoder: {
    repo: 'ggml-org/Soprano-1.1-80M-GGUF',
    file: 'mmproj-Soprano-1.1-80M-F16.gguf',
    size: 60_821_216,
  },
} as const;

// 语音状态
export interface VoiceStatus {
  whisperServer: string | null;
  whisperModel: string | null;
  // llama-server 旁边的 llama-tts
  ttsTool: string | null;
  ttsModel: string | null;
  ttsVocoder: string | null;
  download: VoiceDownload | null;
}

// 下载进度
export interface VoiceDownload {
  what: string;
  done: number;
  total: number | null;
  error?: string;
}

// 获取资源
export type VoiceGet =
  | { kind: 'whisper-build'; gpu: boolean }
  | { kind: 'whisper-model'; file: string }
  | { kind: 'tts' };

// 清理转写结果里的非文字标记
export function cleanTranscript(text: string): string {
  return text
    .replace(
      /\[(BLANK_AUDIO|MUSIC|NOISE|SILENCE|INAUDIBLE|Music|Silence|Applause|Laughter)[^\]]*\]/gi,
      ' ',
    )
    .replace(/\((music|silence|noise|inaudible)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 可朗读文本：去掉思考、代码、链接、表格与 Markdown 标记
export function speakableText(markdown: string): string {
  return markdown
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' (code) ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~]{1,3}([^*_~\n]+)[*_~]{1,3}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// 按句子切成不超过 max 字符的段
export function speechParts(text: string, max = 280): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [];
  const parts: string[] = [];
  let cur = '';
  for (const s0 of sentences) {
    let s = s0.trim();
    while (s.length > max) {
      let at = s.lastIndexOf(' ', max);
      if (at < max / 2) at = max;
      if (cur) parts.push(cur);
      cur = '';
      parts.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (!s) continue;
    if (cur && cur.length + 1 + s.length > max) {
      parts.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

// 浮点采样（[-1, 1]）→ 16-bit 单声道 WAV
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string): void => {
    for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

// 是否为 WAV 文件（RIFF....WAVE）
export function isWav(b: Uint8Array): boolean {
  return (
    b.length > 44 &&
    String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...b.subarray(8, 12)) === 'WAVE'
  );
}
