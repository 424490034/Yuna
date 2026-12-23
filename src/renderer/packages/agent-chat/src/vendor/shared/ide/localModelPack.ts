// info 本地模型整合包契约
// info 主进程导入器、渲染层卡片与整合包目录约定共用本文件

import type { LocalSttTier, LocalTtsModelId } from './localVoiceModels';

/** 整合包清单文件名 */
export const LOCAL_MODEL_PACK_MANIFEST = 'manifest.json';

/** 整合包清单版本 */
export const LOCAL_MODEL_PACK_SCHEMA_VERSION = 1;

/** 整合包下载地址（网盘分享链接，含提取码；为空时下载按钮禁用） */
export const LOCAL_MODEL_PACK_DOWNLOAD_URL = 'https://pan.quark.cn/s/f04aa67be7aa?pwd=BzYp';

/** 简版整合包下载地址（网盘分享链接，含提取码；为空时简版下载按钮禁用） */
export const LOCAL_MODEL_PACK_LITE_DOWNLOAD_URL = 'https://pan.quark.cn/s/a65db9740768?pwd=wLnF';

/** 整合包发布记录 */
export interface LocalModelPackRelease {
  /** 语义版本号 */
  version: string;
  /** 该版本下载地址 */
  downloadUrl: string;
  /** 更新说明 */
  notes?: string;
}

/** 应用内置整合包版本表（按版本升序维护） */
export const LOCAL_MODEL_PACK_RELEASES: readonly LocalModelPackRelease[] = [
  {
    version: '1.0.0',
    downloadUrl: LOCAL_MODEL_PACK_DOWNLOAD_URL,
    notes: '首个离线整合包版本',
  },
];

/** 整合包平台标识 */
export type LocalModelPackPlatform =
  | 'win32-x64'
  | 'win32-arm64'
  | 'darwin-x64'
  | 'darwin-arm64'
  | 'linux-x64'
  | 'linux-arm64'
  | 'universal';

/** 整合包覆盖的资源键 */
export type LocalModelPackResourceKey =
  | `stt:${LocalSttTier}`
  | `tts:${LocalTtsModelId}`
  | 'embedding'
  | 'ocr'
  | 'onnxruntime'
  | 'ffmpeg'
  | 'filee';

/** 整合包清单资源声明 */
export interface LocalModelPackResources {
  /** STT 档位列表 */
  stt?: LocalSttTier[];
  /** TTS 模型列表（含 gptsovits） */
  tts?: LocalTtsModelId[];
  /** 是否包含 Embedding */
  embedding?: boolean;
  /** 是否包含 OCR */
  ocr?: boolean;
  /** 是否包含 ONNX Runtime */
  onnxruntime?: boolean;
  /** 是否包含 FFmpeg 运行时 */
  ffmpeg?: boolean;
  /** 是否包含 Filee CLI、引擎与扩展插件 */
  filee?: boolean;
}

/** 整合包清单 */
export interface LocalModelPackManifest {
  /** 清单结构版本 */
  schemaVersion: number;
  /** 整合包版本 */
  packVersion: string;
  /** 适用平台；universal 表示通用 */
  platform?: LocalModelPackPlatform;
  /** 打包时间 */
  createdAt?: string;
  /** 资源声明 */
  resources: LocalModelPackResources;
  /** 备注 */
  notes?: string;
}

/** 整合包目录约定 */
export const LOCAL_MODEL_PACK_DIRS = {
  stt: {
    tiny: 'stt/whisper-tiny',
    base: 'stt/whisper-base',
    small: 'stt/whisper-small',
  },
  tts: {
    'mms-en': 'tts/mms-en',
    kokoro: 'tts/kokoro',
    'piper-zh': 'tts/piper-zh',
    gptsovits: 'tts/gptsovits',
    // info dsh 档无整合包资源（模型在 dsh 目录内自管），占位路径仅满足键完整性
    'dsh-matcha': 'tts/dsh-matcha',
    // info dsh 云端档无本地资源（官方云端合成），占位路径仅满足键完整性
    'dsh-cloud': 'tts/dsh-cloud',
  },
  embedding: 'embedding/qwen3-embedding-0.6b',
  ocr: 'ocr/paddleocr',
  onnxruntime: 'onnxruntime',
  ffmpeg: 'ffmpeg',
  filee: 'filee',
} as const;

/** 整合包状态 */
export interface LocalModelPackStatus {
  /** 是否已导入 */
  imported: boolean;
  /** 导入根目录 */
  rootDir: string;
  /** 目录与清单是否仍然有效 */
  valid: boolean;
  /** 整合包版本 */
  packVersion?: string;
  /** 导入时间 */
  importedAt?: string;
  /** 清单 */
  manifest: LocalModelPackManifest | null;
  /** 当前已接管资源 */
  covered: LocalModelPackResourceKey[];
  /** 导入时跳过的资源说明 */
  warnings: string[];
  /** 失效原因 */
  error?: string;
}

/** 导入结果 */
export interface LocalModelPackImportResult {
  /** 是否导入成功 */
  ok: boolean;
  /** 导入后的状态 */
  status: LocalModelPackStatus;
}

/** 清除结果 */
export interface LocalModelPackClearResult {
  /** 是否清除成功 */
  ok: boolean;
  /** 已解除的目录 */
  rootDir: string;
}

/** 判断资源声明是否为空 */
export function hasPackResources(resources: LocalModelPackResources): boolean {
  return (
    (resources.stt?.length ?? 0) > 0 ||
    (resources.tts?.length ?? 0) > 0 ||
    resources.embedding === true ||
    resources.ocr === true ||
    resources.onnxruntime === true ||
    resources.ffmpeg === true ||
    resources.filee === true
  );
}

/** 生成 STT 资源键 */
export function sttPackKey(tier: LocalSttTier): LocalModelPackResourceKey {
  return `stt:${tier}`;
}

/** 生成 TTS 资源键 */
export function ttsPackKey(modelId: LocalTtsModelId): LocalModelPackResourceKey {
  return `tts:${modelId}`;
}

/** 解析语义版本数字段 */
function versionParts(version: string): [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = version
    .split('-')[0]
    .split('.')
    .map((part) => Number(part) || 0);
  return [major, minor, patch];
}

/** 比较语义版本：返回 -1/0/1 */
export function comparePackVersions(left: string, right: string): number {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] > rightParts[index] ? 1 : -1;
    }
  }
  return 0;
}

/** 读取版本表中最新的发布记录 */
export function latestPackRelease(): LocalModelPackRelease | null {
  if (LOCAL_MODEL_PACK_RELEASES.length === 0) return null;
  return LOCAL_MODEL_PACK_RELEASES.reduce((latest, item) =>
    comparePackVersions(item.version, latest.version) > 0 ? item : latest,
  );
}
