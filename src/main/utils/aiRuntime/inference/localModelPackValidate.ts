// info 本地模型整合包清单与资源校验
// info 导入前只读检查目录/权重/引擎标记，避免挂载半成品

import fs from 'node:fs';
import path from 'node:path';

import {
  LOCAL_MODEL_PACK_DIRS,
  LOCAL_MODEL_PACK_MANIFEST,
  LOCAL_MODEL_PACK_SCHEMA_VERSION,
  hasPackResources,
  sttPackKey,
  ttsPackKey,
  type LocalModelPackManifest,
  type LocalModelPackResourceKey,
} from '../../../../shared/ide/localModelPack';
import { LOCAL_STT_MODELS, LOCAL_TTS_MODELS, type LocalSttTier, type LocalTtsModelId } from '../../../../shared/ide/localVoiceModels';
import { LOCAL_MODELS } from './localModelCatalog';
import {
  validateFfmpeg,
  validateFilee,
  validateOnnxRuntime,
} from './localModelPackValidateRuntime';

/** 校验后的资源 */
export interface PackResourceValidation {
  /** 资源键 */
  key: LocalModelPackResourceKey;
  /** 整合包内目标目录 */
  target: string;
  /** 是否可用 */
  ok: boolean;
  /** 跳过原因 */
  error?: string;
}

/** 清单解析结果 */
export interface PackManifestResult {
  /** 清单 */
  manifest?: LocalModelPackManifest;
  /** 错误 */
  error?: string;
}

/** 当前平台标识 */
export function currentPackPlatform(): string {
  return `${process.platform}-${process.arch}`;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 读取字符串数组并限制在允许集合内 */
function readStringArray<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T[] | null {
  if (!Array.isArray(value)) return null;
  const result: T[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !allowed.includes(item as T)) return null;
    if (!result.includes(item as T)) result.push(item as T);
  }
  return result;
}

/** 解析并校验清单 */
export function parsePackManifest(raw: unknown): PackManifestResult {
  if (!isRecord(raw)) return { error: '清单不是对象' };
  if (raw.schemaVersion !== LOCAL_MODEL_PACK_SCHEMA_VERSION) {
    return { error: '整合包清单版本不兼容' };
  }
  if (typeof raw.packVersion !== 'string' || !raw.packVersion.trim()) {
    return { error: '整合包缺少版本号' };
  }
  if (typeof raw.platform === 'string' && raw.platform !== 'universal') {
    if (raw.platform !== currentPackPlatform()) {
      return { error: '整合包平台与当前设备不匹配' };
    }
  }
  if (!isRecord(raw.resources)) return { error: '整合包缺少资源声明' };
  const stt = raw.resources.stt === undefined
    ? []
    : readStringArray<LocalSttTier>(
        raw.resources.stt,
        Object.keys(LOCAL_STT_MODELS) as LocalSttTier[],
      );
  const tts = raw.resources.tts === undefined
    ? []
    : readStringArray<LocalTtsModelId>(
        raw.resources.tts,
        Object.keys(LOCAL_TTS_MODELS) as LocalTtsModelId[],
      );
  if (!stt || !tts) return { error: '整合包资源声明包含未知模型' };
  const manifest: LocalModelPackManifest = {
    schemaVersion: LOCAL_MODEL_PACK_SCHEMA_VERSION,
    packVersion: raw.packVersion.trim(),
    ...(typeof raw.platform === 'string' ? { platform: raw.platform as LocalModelPackManifest['platform'] } : {}),
    ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
    ...(typeof raw.notes === 'string' ? { notes: raw.notes } : {}),
    resources: {
      ...(stt.length > 0 ? { stt } : {}),
      ...(tts.length > 0 ? { tts } : {}),
      ...(raw.resources.embedding === true ? { embedding: true } : {}),
      ...(raw.resources.ocr === true ? { ocr: true } : {}),
      ...(raw.resources.onnxruntime === true ? { onnxruntime: true } : {}),
      ...(raw.resources.ffmpeg === true ? { ffmpeg: true } : {}),
      ...(raw.resources.filee === true ? { filee: true } : {}),
    },
  };
  if (!hasPackResources(manifest.resources)) return { error: '整合包没有声明任何资源' };
  return { manifest };
}

/** 读取清单文件 */
export async function readPackManifest(rootDir: string): Promise<PackManifestResult> {
  try {
    const raw = JSON.parse(
      await fs.promises.readFile(path.join(rootDir, LOCAL_MODEL_PACK_MANIFEST), 'utf8'),
    ) as unknown;
    return parsePackManifest(raw);
  } catch {
    return { error: '无法读取整合包清单' };
  }
}

/** 判断文件存在 */
function hasFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}


/** 递归查找文件名 */
function findFile(root: string, name: string): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory() && findFile(full, name)) return true;
    if (entry.isFile() && entry.name === name) return true;
  }
  return false;
}

/** 递归判断扩展名 */
function hasExtension(root: string, extension: string): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory() && hasExtension(full, extension)) return true;
    if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) return true;
  }
  return false;
}

/** 校验语音模型目录 */
function validateVoice(target: string, extraFiles: string[] = []): string | null {
  if (!hasFile(path.join(target, 'config.json'))) return '缺少 config.json';
  if (!hasExtension(target, '.onnx')) return '缺少 ONNX 权重';
  const missing = extraFiles.filter((file) => !hasFile(path.join(target, file)));
  return missing.length > 0 ? `缺少 ${missing.join('、')}` : null;
}

/** 校验 Embedding 目录 */
function validateEmbedding(target: string): string | null {
  if (!findFile(target, LOCAL_MODELS.embedding.readyFile)) return '缺少 Embedding 权重';
  if (!hasFile(path.join(target, 'config.json'))) return '缺少 config.json';
  if (!hasFile(path.join(target, 'tokenizer.json'))) return '缺少 tokenizer.json';
  return null;
}

/** 校验 OCR 目录 */
function validateOcr(target: string): string | null {
  const { weights, dictionary } = LOCAL_MODELS.ocr;
  const files = [weights.detection.fileName, weights.recognition.fileName, dictionary.fileName];
  const missing = files.filter((file) => !hasFile(path.join(target, file)));
  return missing.length > 0 ? `缺少 ${missing.join('、')}` : null;
}

/** 校验单个资源 */
function validateOne(
  key: LocalModelPackResourceKey,
  target: string,
): PackResourceValidation {
  let error: string | null = null;
  if (key === 'embedding') error = validateEmbedding(target);
  else if (key === 'ocr') error = validateOcr(target);
  else if (key === 'onnxruntime') error = validateOnnxRuntime(target);
  else if (key === 'ffmpeg') error = validateFfmpeg(target);
  else if (key === 'filee') error = validateFilee(target);
  else if (key === 'tts:piper-zh') {
    const missing = ['zh_CN-huayan-medium.onnx', 'zh_CN-huayan-medium.onnx.json'].filter(
      (file) => !hasFile(path.join(target, file)),
    );
    if (missing.length > 0) error = `缺少 ${missing.join('、')}`;
  } else if (key === 'tts:gptsovits') {
    const python = path.join(target, 'engine', 'runtime', process.platform === 'win32' ? 'python.exe' : 'bin/python3');
    if (!hasFile(python)) error = '缺少 GPT-SoVITS Python 运行时';
    else if (!hasFile(path.join(target, 'engine', '.complete.json'))) error = '缺少 GPT-SoVITS 完成标记';
  } else {
    error = validateVoice(target);
  }
  return { key, target, ok: error === null, ...(error ? { error } : {}) };
}

/** 校验清单声明的全部资源 */
export function validatePackResources(
  rootDir: string,
  manifest: LocalModelPackManifest,
): PackResourceValidation[] {
  const result: PackResourceValidation[] = [];
  const resources = manifest.resources;
  for (const tier of resources.stt ?? []) {
    const target = path.join(rootDir, ...LOCAL_MODEL_PACK_DIRS.stt[tier as LocalSttTier].split('/'));
    result.push(validateOne(sttPackKey(tier as LocalSttTier), target));
  }
  for (const modelId of resources.tts ?? []) {
    const target = path.join(rootDir, ...LOCAL_MODEL_PACK_DIRS.tts[modelId as LocalTtsModelId].split('/'));
    result.push(validateOne(ttsPackKey(modelId as LocalTtsModelId), target));
  }
  if (resources.embedding) result.push(validateOne('embedding', path.join(rootDir, LOCAL_MODEL_PACK_DIRS.embedding)));
  if (resources.ocr) result.push(validateOne('ocr', path.join(rootDir, LOCAL_MODEL_PACK_DIRS.ocr)));
  if (resources.onnxruntime) result.push(validateOne('onnxruntime', path.join(rootDir, LOCAL_MODEL_PACK_DIRS.onnxruntime)));
  if (resources.ffmpeg) result.push(validateOne('ffmpeg', path.join(rootDir, LOCAL_MODEL_PACK_DIRS.ffmpeg)));
  if (resources.filee) result.push(validateOne('filee', path.join(rootDir, LOCAL_MODEL_PACK_DIRS.filee)));
  return result;
}
