// check-gate 指纹跳过层的纯逻辑层。
//
// 只放常量与无副作用的辅助函数：记录解析、路径解析、参数解析、指纹对比、跳过判定。
// git / 文件系统 / 子进程均通过 effects 注入；执行流见 check-gate-run.ts，真实装配见 check-gate-effects.ts。
// 语义：commit 只移动 HEAD 不改工作区，连续多次 commit 之间工作区内容可完全一致；
// 以“上次通过时的 HEAD 为基线的变更文件内容哈希”作为指纹，指纹一致即结果可复用。

/** 记录格式版本：结构变化时递增，旧记录自动作废 */
export const GATE_RECORD_VERSION = 1;

/** 磁盘缺失文件在指纹中的占位标记（删除同样影响检查结果） */
export const MISSING_FILE_MARKER = 'DELETED';

/** 合法基线形态：完整/缩写十六进制 commit id（防损坏记录把基线变成 git 选项） */
export const BASELINE_PATTERN = /^[0-9a-f]{7,64}$/;

/** 门禁通过记录（check:fast 全绿时落盘，供下次跳过判定） */
export interface GateRecord {
  /** 记录格式版本 */
  version: number;
  /** 记录时的 HEAD（仅作追溯，不参与判定） */
  head: string;
  /** 指纹：相对基线的变更文件路径 → 内容哈希 */
  files: Record<string, string>;
  /** 记录时间（ISO 字符串） */
  recordedAt: string;
}

/** 跳过判定输入：记录为 null 表示无可用历史（不存在 / 解析失败） */
export interface DecideParams {
  /** 上次通过记录，可为 null */
  record: GateRecord | null;
  /** 当前工作区指纹，可为 null（指纹计算失败） */
  current: Record<string, string> | null;
  /** 是否强制执行检查 */
  force: boolean;
}

/** 跳过判定输出 */
export interface DecideResult {
  /** run=执行检查 skip=直接放行 */
  action: 'run' | 'skip';
  /** 人类可读的判定理由（CLI 打印） */
  reason: string;
}

/** 执行流可依赖的外部能力（真实装配见 check-gate-effects.ts，单测注入桩） */
export interface GateEffects {
  /** 读取记录文件原始内容，不存在返回 null */
  readRecord: () => string | null;
  /** 写入记录文件 */
  writeRecord: (raw: string) => void;
  /** 获取当前 HEAD */
  getHead: () => string;
  /** 相对基线列出工作区变更文件（含删除，不含未跟踪） */
  listDiffPaths: (baseline: string) => string[];
  /** 列出未跟踪文件 */
  listUntrackedPaths: () => string[];
  /** 计算文件内容哈希；磁盘不存在返回 null */
  hashFile: (path: string) => string | null;
  /** 执行 check:fast，返回退出码 */
  runChecks: () => number;
  /** 当前时间（ISO 字符串） */
  now: () => string;
  /** 输出日志 */
  log: (message: string) => void;
}

/**
 * 解析记录文件内容。
 * 任何不合法输入（缺失 / 坏 JSON / 版本不符 / 字段缺失 / head 非十六进制）一律返回 null，
 * 调用方按“无记录”处理，宁可重检不可误跳。
 */
export function parseGateRecord(raw: string | null): GateRecord | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const candidate = data as Partial<GateRecord>;
  if (candidate.version !== GATE_RECORD_VERSION) return null;
  if (typeof candidate.head !== 'string' || !BASELINE_PATTERN.test(candidate.head)) return null;
  if (typeof candidate.recordedAt !== 'string') return null;
  if (!candidate.files || typeof candidate.files !== 'object' || Array.isArray(candidate.files)) {
    return null;
  }
  return candidate as GateRecord;
}

/** 序列化记录为落盘文本 */
export function serializeRecord(record: GateRecord): string {
  return JSON.stringify(record, null, 2);
}

/**
 * 解析 git -z 输出的路径列表。
 * -z 模式下路径以 NUL 分隔且不加引号转义，中文等非 ASCII 路径原样保留（防 core.quotepath C 转义）。
 */
export function parseGitPathOutput(raw: string): string[] {
  return raw.split('\0').filter(Boolean);
}

/** 解析命令行参数；未知参数直接抛错，打错参数不会静默执行 */
export function parseGateArgs(argv: string[]): { force: boolean; dryRun: boolean } {
  let force = false;
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--force') {
      force = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else {
      throw new Error(`未知参数：${arg}（可用：--force、--dry-run）`);
    }
  }
  return { force, dryRun };
}

/**
 * 对比两份指纹，产出差异摘要。
 * 覆盖三类变化：内容变更 / 新增文件 / 消失文件（含从变更集中退出）。
 */
export function diffFingerprints(
  stored: Record<string, string>,
  current: Record<string, string>,
): string[] {
  const diffs: string[] = [];
  for (const [path, hash] of Object.entries(current)) {
    const storedHash = stored[path];
    if (storedHash === undefined) {
      diffs.push(`新增变更文件: ${path}`);
    } else if (storedHash !== hash) {
      diffs.push(`文件内容变更: ${path}`);
    }
  }
  for (const path of Object.keys(stored)) {
    if (!(path in current)) {
      diffs.push(`变更文件消失: ${path}`);
    }
  }
  return diffs;
}

/**
 * 构建当前工作区指纹：基线变更集 ∪ 未跟踪文件，逐文件取内容哈希。
 * 磁盘缺失的路径（删除）以占位标记入指纹——删除同样改变检查输入。
 */
export function computeFingerprint(
  effects: Pick<GateEffects, 'listDiffPaths' | 'listUntrackedPaths' | 'hashFile'>,
  baseline: string,
): Record<string, string> {
  const paths = new Set<string>();
  for (const path of effects.listDiffPaths(baseline)) {
    paths.add(path);
  }
  for (const path of effects.listUntrackedPaths()) {
    paths.add(path);
  }
  const files: Record<string, string> = {};
  for (const path of [...paths].sort()) {
    const hash = effects.hashFile(path);
    files[path] = hash ?? MISSING_FILE_MARKER;
  }
  return files;
}

/**
 * 跳过判定。
 * 规则：无记录执行；指纹计算失败保守执行；强制模式执行；指纹一致跳过；否则执行并附差异摘要。
 */
export function decideGate(params: DecideParams): DecideResult {
  const { record, current, force } = params;
  if (!record) {
    return { action: 'run', reason: '无历史通过记录' };
  }
  if (current === null) {
    return { action: 'run', reason: '指纹计算失败，保守执行检查' };
  }
  if (force) {
    return { action: 'run', reason: '强制模式' };
  }
  const diffs = diffFingerprints(record.files, current);
  if (diffs.length === 0) {
    return {
      action: 'skip',
      reason: `指纹与上次通过一致（记录于 ${record.recordedAt}），跳过重复检查`,
    };
  }
  const preview = diffs.slice(0, 3).join('；');
  const more = diffs.length > 3 ? ` 等 ${diffs.length} 项` : '';
  return { action: 'run', reason: `检测到变更：${preview}${more}` };
}
