// info 本地模型整合包导入、清除与状态
// info 整合包资源优先接管，缺失项保持原本地资源；清除只解除挂载不删除整合包

import fs from 'node:fs';
import path from 'node:path';

import type {
  LocalModelPackClearResult,
  LocalModelPackImportResult,
  LocalModelPackResourceKey,
  LocalModelPackStatus,
} from '../../../../shared/ide/localModelPack';
import {
  LOCAL_MODEL_PACK_DIRS,
  sttPackKey,
  ttsPackKey,
} from '../../../../shared/ide/localModelPack';
import { LOCAL_STT_MODELS, LOCAL_TTS_MODELS, type LocalSttTier, type LocalTtsModelId } from '../../../../shared/ide/localVoiceModels';
import { getFileeEngineDir } from '../../filee/paths';
import { getFileeSettings, updateFileeSettings } from '../../filee/fileeSettings';
import { getGptSovitsSettings, updateGptSovitsSettings } from './gptsovits/gptsovitsSettings';
import { setExternalModelPath, getExternalModelPath } from './localModelSettings';
import {
  EMBEDDING_MODELS_DIR,
  FFMPEG_RUNTIME_DIR,
  LOCAL_MODEL_PACK_GPTSOVITS_DATA_DIR,
  ONNXRUNTIME_DIR,
  STT_MODELS_DIR,
  TTS_MODELS_DIR,
} from './localModelPaths';
import { writeVoiceMarker } from './externalModelFs';
import {
  mountDirectory,
  mountEmbeddingDirectory,
  packPathExists,
  unmountRecord,
  type PackMountRecord,
} from './localModelPackFs';
import { getLocalModelPackState, saveLocalModelPackState, clearLocalModelPackState, type LocalModelPackState } from './localModelPackSettings';
import { readPackManifest, validatePackResources, type PackResourceValidation } from './localModelPackValidate';
import type { LocalModelKind } from './LocalModelDownloadService';

/** 空状态 */
function emptyStatus(): LocalModelPackStatus {
  return {
    imported: false,
    rootDir: '',
    valid: false,
    manifest: null,
    covered: [],
    warnings: [],
  };
}

/** 构造导入前设置 */
function readPreviousSettings() {
  const filee = getFileeSettings();
  const gpt = getGptSovitsSettings();
  return {
    fileeInstallDir: filee.installDir,
    gptsovitsEngineDir: gpt.engineDir,
    gptsovitsDataDir: gpt.dataDir,
    ocrPath: getExternalModelPath('ocr', 'ocr'),
  };
}

/** 应用 FFmpeg 运行时路径 */
async function applyFfmpegRuntime(): Promise<void> {
  const { setLocalModelFfmpegRoot } = await import('../../node/ffmpegResolver');
  const { applyFfmpegRuntimePaths } = await import('../../node/ffmpegRuntimeApply');
  setLocalModelFfmpegRoot(FFMPEG_RUNTIME_DIR);
  applyFfmpegRuntimePaths();
}

/** 迁移并确保 GPT-SoVITS 专属数据目录存在 */
function ensureGptSovitsData(sourceDirs: readonly string[]): string {
  const dataDir = LOCAL_MODEL_PACK_GPTSOVITS_DATA_DIR;
  if (!fs.existsSync(dataDir)) {
    for (const source of sourceDirs) {
      if (source && fs.existsSync(source) && fs.statSync(source).isDirectory()) {
        fs.cpSync(source, dataDir, { recursive: true });
        break;
      }
    }
  }
  fs.mkdirSync(path.join(dataDir, 'refs'), { recursive: true });
  const voices = path.join(dataDir, 'voices.json');
  if (!fs.existsSync(voices)) {
    fs.writeFileSync(voices, JSON.stringify({ default: '', idle_unload_sec: 600, voices: {} }), 'utf8');
  }
  return dataDir;
}

/** 按资源类型执行挂载 */
async function mountResource(
  validation: PackResourceValidation,
  rootDir: string,
  previousGptSovitsDataDir: string,
): Promise<PackMountRecord[]> {
  const { key, target } = validation;
  if (key.startsWith('stt:')) {
    const tier = key.slice(4) as LocalSttTier;
    const repo = LOCAL_STT_MODELS[tier].repo;
    const mount = await mountDirectory(path.join(STT_MODELS_DIR, ...repo.split('/')), target);
    await writeVoiceMarker(STT_MODELS_DIR, tier, repo);
    return [mount];
  }
  if (key.startsWith('tts:')) {
    const modelId = key.slice(4) as LocalTtsModelId;
    if (modelId === 'gptsovits') {
      const dataDir = ensureGptSovitsData([
        previousGptSovitsDataDir,
        path.join(target, 'data'),
      ]);
      updateGptSovitsSettings({ engineDir: path.join(target, 'engine'), dataDir });
      return [];
    }
    const repo = LOCAL_TTS_MODELS[modelId].repo;
    const mount = await mountDirectory(path.join(TTS_MODELS_DIR, ...repo.split('/')), target);
    await writeVoiceMarker(TTS_MODELS_DIR, modelId, repo);
    return [mount];
  }
  if (key === 'embedding') {
    const repo = 'onnx-community/Qwen3-Embedding-0.6B-ONNX';
    return [await mountEmbeddingDirectory(path.join(EMBEDDING_MODELS_DIR, ...repo.split('/')), target)];
  }
  if (key === 'ocr') {
    setExternalModelPath('ocr', 'ocr', target);
    return [];
  }
  if (key === 'onnxruntime') return [await mountDirectory(ONNXRUNTIME_DIR, target)];
  if (key === 'ffmpeg') return [await mountDirectory(FFMPEG_RUNTIME_DIR, target)];
  if (key === 'filee') {
    updateFileeSettings({ installDir: path.join(rootDir, LOCAL_MODEL_PACK_DIRS.filee) });
    return [await mountDirectory(getFileeEngineDir(), path.join(target, 'engines'))];
  }
  return [];
}

/** 清除状态并恢复原设置 */
async function clearState(state: LocalModelPackState): Promise<void> {
  for (const mount of [...state.mounts].reverse()) {
    await unmountRecord(mount).catch(() => undefined);
  }
  setExternalModelPath('ocr', 'ocr', state.previous.ocrPath || null);
  updateFileeSettings({ installDir: state.previous.fileeInstallDir });
  updateGptSovitsSettings({
    engineDir: state.previous.gptsovitsEngineDir,
    dataDir: state.previous.gptsovitsDataDir,
  });
  await applyFfmpegRuntime();
  clearLocalModelPackState();
}

/** 读取整合包状态 */
export function getLocalModelPackStatus(): LocalModelPackStatus {
  const state = getLocalModelPackState();
  if (!state) return emptyStatus();
  let rootOk = false;
  try {
    rootOk = fs.statSync(state.rootDir).isDirectory();
  } catch {
    rootOk = false;
  }
  const mountsOk = state.mounts.every((mount) => packPathExists(mount.linkPath));
  return {
    imported: true,
    rootDir: state.rootDir,
    valid: rootOk && mountsOk,
    packVersion: state.manifest.packVersion,
    importedAt: state.importedAt,
    manifest: state.manifest,
    covered: state.covered,
    warnings: state.warnings,
    ...(rootOk ? {} : { error: 'pack-root-missing' }),
    ...(rootOk && !mountsOk ? { error: 'pack-mount-missing' } : {}),
  };
}

/** 导入整合包 */
export async function importLocalModelPack(dir: string): Promise<LocalModelPackImportResult> {
  const rawDir = typeof dir === 'string' ? dir.trim() : '';
  const rootDir = rawDir ? path.normalize(rawDir) : '';
  if (!rootDir || !path.isAbsolute(rootDir)) {
    return { ok: false, status: { ...emptyStatus(), error: 'pack-invalid-path' } };
  }
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(rootDir);
  } catch {
    return { ok: false, status: { ...emptyStatus(), rootDir, error: 'pack-invalid-path' } };
  }
  if (!stat.isDirectory()) {
    return { ok: false, status: { ...emptyStatus(), rootDir, error: 'pack-invalid-path' } };
  }
  const parsed = await readPackManifest(rootDir);
  if (!parsed.manifest) {
    return { ok: false, status: { ...emptyStatus(), rootDir, error: parsed.error ?? 'pack-invalid-manifest' } };
  }
  const validations = validatePackResources(rootDir, parsed.manifest);
  const available = validations.filter((item) => item.ok);
  if (available.length === 0) {
    return { ok: false, status: { ...emptyStatus(), rootDir, error: 'pack-no-usable-resource' } };
  }
  const existing = getLocalModelPackState();
  if (existing) await clearState(existing);
  const previous = readPreviousSettings();
  const created: PackMountRecord[] = [];
  try {
    for (const item of available) {
      // info 逐个挂载，失败时回滚已挂载项
      created.push(...(await mountResource(item, rootDir, previous.gptsovitsDataDir)));
    }
    const state: LocalModelPackState = {
      rootDir,
      importedAt: new Date().toISOString(),
      manifest: parsed.manifest,
      covered: available.map((item) => item.key),
      warnings: validations.filter((item) => !item.ok).map((item) => `${item.key}: ${item.error ?? 'resource-invalid'}`),
      mounts: created,
      previous,
    };
    saveLocalModelPackState(state);
    await applyFfmpegRuntime();
    return { ok: true, status: getLocalModelPackStatus() };
  } catch (error) {
    for (const mount of [...created].reverse()) {
      await unmountRecord(mount).catch(() => undefined);
    }
    setExternalModelPath('ocr', 'ocr', previous.ocrPath || null);
    updateFileeSettings({ installDir: previous.fileeInstallDir });
    updateGptSovitsSettings({ engineDir: previous.gptsovitsEngineDir, dataDir: previous.gptsovitsDataDir });
    await applyFfmpegRuntime().catch(() => undefined);
    return {
      ok: false,
      status: {
        ...emptyStatus(),
        rootDir,
        error: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/** 清除整合包配置 */
export async function clearLocalModelPack(): Promise<LocalModelPackClearResult> {
  const state = getLocalModelPackState();
  if (!state) return { ok: true, rootDir: '' };
  await clearState(state);
  return { ok: true, rootDir: state.rootDir };
}

/** 判断指定模型是否由整合包接管 */
export function isLocalModelPackManaged(
  kind: LocalModelKind,
  query?: { tier?: unknown; modelId?: unknown },
): boolean {
  const state = getLocalModelPackState();
  if (!state || !fs.existsSync(state.rootDir)) return false;
  let key: LocalModelPackResourceKey | null = null;
  if (kind === 'stt') {
    const tier = typeof query?.tier === 'string' ? (query.tier as LocalSttTier) : 'base';
    key = sttPackKey(tier);
  } else if (kind === 'tts') {
    const modelId = typeof query?.modelId === 'string' ? (query.modelId as LocalTtsModelId) : 'mms-en';
    key = ttsPackKey(modelId);
  } else {
    key = kind;
  }
  return state.covered.includes(key);
}
