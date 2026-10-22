/**
 * 计划自动保存（文件名归一化 + 独占认领）
 *
 * 口径：
 * - 保存文件名由标题归一化为 `<TOPIC>_PLAN.md`（大写、非字母数字转下划线、长度上限 32）；
 * - 目录缺省为项目级 `.plans`（可覆盖）；
 * - 写入用**独占创建**（`wx`）：同名冲突时依次尝试 `<stem>-<n>.md`，避免并发批准互相覆盖。
 */
import * as fs from 'node:fs/promises';
import path from 'node:path';

/** 保存文件名主干长度上限 */
export const PLAN_SAVE_STEM_MAX_LENGTH = 32;

/** 自动保存候选上限 */
export const MAX_AUTOSAVE_CANDIDATES = 1000;

/** 文件系统最小接口（便于测试注入） */
export interface PlanAutosaveFs {
  /** 创建目录（递归） */
  mkdir(dir: string): Promise<void>;
  /** 写入文件（`flag: 'wx'` 表示独占创建） */
  writeFile(file: string, content: string, options: { flag: string }): Promise<void>;
}

/** 默认文件系统实现 */
const defaultFs: PlanAutosaveFs = {
  mkdir: (dir) => fs.mkdir(dir, { recursive: true }).then(() => undefined),
  writeFile: (file, content, options) => fs.writeFile(file, content, { flag: options.flag }),
};

/**
 * 由标题生成保存文件名
 *
 * @param title 标题
 * @returns `<TOPIC>_PLAN.md`
 */
export function planSaveFileName(title: string): string {
  let stem = title
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (stem.length > PLAN_SAVE_STEM_MAX_LENGTH) {
    const cut = stem.lastIndexOf('_', PLAN_SAVE_STEM_MAX_LENGTH);
    stem = cut > 0 ? stem.slice(0, cut) : stem.slice(0, PLAN_SAVE_STEM_MAX_LENGTH);
  }
  if (!stem || stem === 'PLAN') {
    return 'PLAN.md';
  }
  return `${stem.endsWith('_PLAN') ? stem : `${stem}_PLAN`}.md`;
}

/**
 * 缺省自动保存目录
 *
 * @param cwd 工作区根
 * @returns `<cwd>/.plans`
 */
export function defaultPlanAutosaveDir(cwd: string): string {
  return path.join(cwd, '.plans');
}

/**
 * 解析自动保存目录
 *
 * @param configured 配置值（空表示用缺省）
 * @param cwd 工作区根
 * @returns 绝对目录
 */
export function resolvePlanAutosaveDir(configured: string | undefined, cwd: string): string {
  const raw = typeof configured === 'string' ? configured.trim() : '';
  if (!raw) {
    return defaultPlanAutosaveDir(cwd);
  }
  if (path.isAbsolute(raw)) {
    return path.normalize(raw);
  }
  return path.resolve(cwd, raw);
}

/** 生成第 index 个候选路径 */
function autosaveCandidate(dir: string, filename: string, index: number): string {
  if (index === 0) {
    return path.join(dir, filename);
  }
  const ext = path.extname(filename);
  const stem = filename.slice(0, filename.length - ext.length);
  return path.join(dir, `${stem}-${index}${ext}`);
}

/**
 * 独占认领一个可用路径并写入
 *
 * @param dir 目标目录
 * @param filename 目标文件名
 * @param planContent 计划正文
 * @param fsImpl 文件系统实现
 * @returns 实际写入路径
 */
export async function claimAutosavePath(
  dir: string,
  filename: string,
  planContent: string,
  fsImpl: PlanAutosaveFs = defaultFs,
): Promise<string> {
  for (let index = 0; index < MAX_AUTOSAVE_CANDIDATES; index += 1) {
    const candidate = autosaveCandidate(dir, filename, index);
    try {
      await fsImpl.writeFile(candidate, planContent, { flag: 'wx' });
      return candidate;
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  const fallback = path.join(dir, `${Date.now()}-${filename}`);
  await fsImpl.writeFile(fallback, planContent, { flag: 'wx' });
  return fallback;
}

/** 自动保存入参 */
export interface AutosaveApprovedPlanInput {
  /** 是否启用 */
  enabled: boolean;
  /** 工作区根 */
  cwd: string;
  /** 配置的目录（可空） */
  configuredDir?: string;
  /** 计划标题 */
  title: string;
  /** 计划正文 */
  planContent: string;
  /** 文件系统实现 */
  fsImpl?: PlanAutosaveFs;
}

/**
 * 自动保存已批准的计划
 *
 * @param input 保存入参
 * @returns 保存路径；未启用或正文为空时返回 null
 */
export async function autosaveApprovedPlan(
  input: AutosaveApprovedPlanInput,
): Promise<string | null> {
  if (!input.enabled) {
    return null;
  }
  if (!input.planContent.trim()) {
    return null;
  }
  const fsImpl = input.fsImpl ?? defaultFs;
  const dir = resolvePlanAutosaveDir(input.configuredDir, input.cwd);
  await fsImpl.mkdir(dir);
  return claimAutosavePath(dir, planSaveFileName(input.title), input.planContent, fsImpl);
}
