// info 本地模型整合包配置持久化
// info 记录根目录、清单、挂载记录与导入前的原设置，供清除时恢复

import path from 'node:path';

import { StoreStorageKey } from '../../../consts';
import { store } from '../../nodeServer/store/basicsModel';
import type {
  LocalModelPackManifest,
  LocalModelPackResourceKey,
} from '../../../../shared/ide/localModelPack';
import type { PackMountRecord } from './localModelPackFs';

/** 整合包导入前的原设置 */
export interface LocalModelPackPreviousSettings {
  /** Filee 原安装目录 */
  fileeInstallDir: string;
  /** GPT-SoVITS 原引擎目录 */
  gptsovitsEngineDir: string;
  /** GPT-SoVITS 原数据目录 */
  gptsovitsDataDir: string;
  /** OCR 原外部目录 */
  ocrPath: string;
}

/** 整合包持久化状态 */
export interface LocalModelPackState {
  /** 整合包根目录 */
  rootDir: string;
  /** 导入时间 */
  importedAt: string;
  /** 清单 */
  manifest: LocalModelPackManifest;
  /** 已接管资源 */
  covered: LocalModelPackResourceKey[];
  /** 跳过资源说明 */
  warnings: string[];
  /** 挂载记录 */
  mounts: PackMountRecord[];
  /** 导入前设置 */
  previous: LocalModelPackPreviousSettings;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 归一化字符串 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 归一化挂载记录 */
function normalizeMount(value: unknown): PackMountRecord | null {
  if (!isRecord(value)) return null;
  const kind = value.kind === 'embedding' ? 'embedding' : 'dir';
  const linkPath = readString(value.linkPath);
  const target = readString(value.target);
  if (!linkPath || !target) return null;
  return {
    kind,
    linkPath,
    target,
    ...(readString(value.backupPath) ? { backupPath: readString(value.backupPath) } : {}),
    ...(readString(value.previousLinkTarget)
      ? { previousLinkTarget: readString(value.previousLinkTarget) }
      : {}),
    ...(Array.isArray(value.children)
      ? {
          children: value.children.filter(
            (item): item is string => typeof item === 'string',
          ),
        }
      : {}),
  };
}

/** 归一化清单 */
function normalizeManifest(value: unknown): LocalModelPackManifest | null {
  if (!isRecord(value) || !isRecord(value.resources)) return null;
  const resources = value.resources;
  const strings = (items: unknown): string[] =>
    Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string') : [];
  return {
    schemaVersion: typeof value.schemaVersion === 'number' ? value.schemaVersion : 0,
    packVersion: readString(value.packVersion),
    ...(typeof value.platform === 'string' ? { platform: value.platform } : {}),
    ...(typeof value.createdAt === 'string' ? { createdAt: value.createdAt } : {}),
    ...(typeof value.notes === 'string' ? { notes: value.notes } : {}),
    resources: {
      ...(strings(resources.stt).length > 0 ? { stt: strings(resources.stt) } : {}),
      ...(strings(resources.tts).length > 0 ? { tts: strings(resources.tts) } : {}),
      ...(resources.embedding === true ? { embedding: true } : {}),
      ...(resources.ocr === true ? { ocr: true } : {}),
      ...(resources.onnxruntime === true ? { onnxruntime: true } : {}),
      ...(resources.ffmpeg === true ? { ffmpeg: true } : {}),
      ...(resources.filee === true ? { filee: true } : {}),
    },
  } as LocalModelPackManifest;
}

/** 读取整合包配置 */
export function getLocalModelPackState(): LocalModelPackState | null {
  try {
    const raw = store.get<unknown>(StoreStorageKey.LocalModelPackSettingsStore);
    if (!isRecord(raw)) return null;
    const rootDir = readString(raw.rootDir);
    const manifest = normalizeManifest(raw.manifest);
    if (!rootDir || !path.isAbsolute(rootDir) || !manifest) return null;
    const previous = isRecord(raw.previous) ? raw.previous : {};
    return {
      rootDir,
      importedAt: readString(raw.importedAt),
      manifest,
      covered: Array.isArray(raw.covered)
        ? raw.covered.filter(
            (item): item is LocalModelPackResourceKey => typeof item === 'string',
          )
        : [],
      warnings: Array.isArray(raw.warnings)
        ? raw.warnings.filter((item): item is string => typeof item === 'string')
        : [],
      mounts: Array.isArray(raw.mounts)
        ? raw.mounts
            .map((item) => normalizeMount(item))
            .filter((item): item is PackMountRecord => item !== null)
        : [],
      previous: {
        fileeInstallDir: readString(previous.fileeInstallDir),
        gptsovitsEngineDir: readString(previous.gptsovitsEngineDir),
        gptsovitsDataDir: readString(previous.gptsovitsDataDir),
        ocrPath: readString(previous.ocrPath),
      },
    };
  } catch {
    return null;
  }
}

/** 写入整合包配置 */
export function saveLocalModelPackState(state: LocalModelPackState): void {
  store.set(StoreStorageKey.LocalModelPackSettingsStore, state);
}

/** 清除整合包配置 */
export function clearLocalModelPackState(): void {
  store.delete(StoreStorageKey.LocalModelPackSettingsStore);
}
