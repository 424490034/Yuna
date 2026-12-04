/**
 * clawhubScriptGate — ClawHub 原生 CLI 技能安装脚本门禁
 *
 * 口径：
 * - 安装前基于 CLI inspect 文件清单预检脚本/命令/可执行/安装钩子，默认拒绝；
 * - inspect 不可用时返回 unsupported，绝不静默执行安装；
 * - 安装后再次扫描真实目录并比对 registry 摘要，任一失败清理半成品。
 */

import {
  evaluateSkillPackageGate,
  isSafePackageEntryPath,
  type SkillGateFile,
  type SkillScriptFinding,
} from '../../aiRuntime/ide/skills/skillScriptGateCore';

/** 门禁失败原因码 */
export type ClawhubGateReason =
  | 'unsupported'
  | 'unsafe-path'
  | 'scripts-require-approval'
  | 'integrity-mismatch';

/** inspect 返回的包内文件条目 */
export interface ClawhubInspectEntry {
  /** 包内相对路径 */
  path: string;
  /** 解压后字节数 */
  size?: number | null;
  /** registry 提供的 sha256 摘要 */
  sha256?: string | null;
}

/** inspect 预检快照 */
export interface ClawhubInspectSnapshot {
  /** 解析出的版本号（空表示 latest） */
  version: string | null;
  /** 文件清单 */
  files: ClawhubInspectEntry[];
}

/** 落盘摘要条目 */
export interface ClawhubDigestEntry {
  /** 包内相对路径 */
  path: string;
  /** 实际 sha256（读取失败为空串） */
  sha256: string;
}

/** 安装后扫描结论 */
export interface ClawhubInstalledScan {
  /** 路径是否安全 */
  ok: boolean;
  /** 脚本/命令/安装钩子命中 */
  findings: SkillScriptFinding[];
  /** 不安全路径 */
  unsafePaths: string[];
  /** 扫描失败原因 */
  error?: string;
}

/** 安装门禁依赖 */
export interface ClawhubInstallGateDeps {
  /** 预检：读取远端文件清单 */
  inspect: () => Promise<ClawhubInspectSnapshot>;
  /** 预检：读取远端文本文件 */
  readTextFile: (params: { snapshot: ClawhubInspectSnapshot; filePath: string }) => Promise<string | null>;
  /** 执行安装 */
  install: (snapshot: ClawhubInspectSnapshot) => Promise<void>;
  /** 安装后扫描真实目录 */
  scanInstalled: () => Promise<ClawhubInstalledScan>;
  /** 安装后完整性比对 */
  verifyIntegrity: (snapshot: ClawhubInspectSnapshot) => Promise<string[]>;
  /** 成功后清理临时备份 */
  finalize: (snapshot: ClawhubInspectSnapshot) => Promise<void>;
  /** 失败回滚半成品 */
  rollback: () => Promise<void>;
}

/** 安装门禁结果 */
export interface ClawhubInstallGateResult {
  /** 命中项（预检 + 落盘） */
  findings: SkillScriptFinding[];
  /** 不安全路径 */
  unsafePaths: string[];
}

/** 门禁错误（携带原因码） */
export class ClawhubGateError extends Error {
  /** 失败原因码 */
  readonly reason: ClawhubGateReason;

  constructor(reason: ClawhubGateReason, message: string) {
    super(message);
    this.name = 'ClawhubGateError';
    this.reason = reason;
  }
}

/** 声明文件名单（用于提取安装钩子与命令） */
const DECLARATION_FILE_NAMES = new Set(['package.json', 'manifest.json', 'skill.md']);

/** 安全解析 JSON（失败返回 null） */
function parseJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 截取首个 JSON 对象文本，容忍命令行前后附加输出 */
function extractJsonObjectText(raw: string): string {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return raw;
  }
  return raw.slice(start, end + 1);
}

/** 统一转错误文案 */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 取路径末段小写文件名 */
function getBaseName(filePath: string): string {
  return filePath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
}

/** 判断文件是否为需要读取内容的声明文件 */
function isDeclarationFile(filePath: string): boolean {
  return DECLARATION_FILE_NAMES.has(getBaseName(filePath));
}

/** 校验 ClawHub slug 不包含路径分隔与穿越段 */
export function isSafeClawhubSlug(slug: string): boolean {
  if (!slug || slug.includes('/') || slug.includes('\\') || slug.includes('..')) {
    return false;
  }
  return isSafePackageEntryPath(slug);
}

/** 从 inspect --files --json 输出解析预检快照 */
export function parseClawhubInspectSnapshot(raw: string): ClawhubInspectSnapshot | null {
  const parsed = parseJsonSafe(extractJsonObjectText(raw));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const versionValue = (parsed as Record<string, unknown>).version;
  if (!versionValue || typeof versionValue !== 'object' || Array.isArray(versionValue)) {
    return null;
  }
  const versionRecord = versionValue as Record<string, unknown>;
  const versionText = typeof versionRecord.version === 'string' ? versionRecord.version.trim() : '';
  if (!Array.isArray(versionRecord.files)) {
    return null;
  }
  const files: ClawhubInspectEntry[] = [];
  for (const item of versionRecord.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const entry = item as Record<string, unknown>;
    const entryPath = typeof entry.path === 'string' ? entry.path.trim() : '';
    if (!entryPath) {
      continue;
    }
    files.push({
      path: entryPath,
      size: typeof entry.size === 'number' ? entry.size : null,
      sha256: typeof entry.sha256 === 'string' ? entry.sha256.trim().toLowerCase() : null,
    });
  }
  if (files.length === 0) {
    return null;
  }
  return { version: versionText || null, files };
}

/** 从 inspect --file --json 输出解析文件内容 */
export function parseClawhubFileContent(raw: string): string | null {
  const parsed = parseJsonSafe(extractJsonObjectText(raw));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const fileValue = (parsed as Record<string, unknown>).file;
  if (!fileValue || typeof fileValue !== 'object' || Array.isArray(fileValue)) {
    return null;
  }
  const content = (fileValue as Record<string, unknown>).content;
  return typeof content === 'string' ? content : null;
}

/** 预检结论 */
export interface ClawhubPreflightResult {
  /** 预检是否允许继续 */
  ok: boolean;
  /** 结论码 */
  reason: ClawhubGateReason | 'ok';
  /** 命中项 */
  findings: SkillScriptFinding[];
  /** 不安全路径 */
  unsafePaths: string[];
  /** 失败说明 */
  error?: string;
  /** 通过时的预检快照 */
  snapshot?: ClawhubInspectSnapshot;
}

/**
 * 安装前预检：inspect 不可用直接 unsupported；路径穿越拒绝；
 * 读取声明文件提取安装钩子/命令；未显式批准时拒绝含脚本的技能。
 */
export async function preflightClawhubSkill(
  deps: Pick<ClawhubInstallGateDeps, 'inspect' | 'readTextFile'>,
  approveScripts: boolean,
): Promise<ClawhubPreflightResult> {
  let snapshot: ClawhubInspectSnapshot;
  try {
    snapshot = await deps.inspect();
  } catch (error) {
    return {
      ok: false,
      reason: 'unsupported',
      findings: [],
      unsafePaths: [],
      error: toErrorMessage(error),
    };
  }

  const unsafePaths = snapshot.files
    .filter((file) => !isSafePackageEntryPath(file.path))
    .map((file) => file.path);
  if (unsafePaths.length > 0) {
    return { ok: false, reason: 'unsafe-path', findings: [], unsafePaths };
  }

  const files: SkillGateFile[] = snapshot.files.map((file) => ({ path: file.path }));
  const packageJson: unknown[] = [];
  const manifestJson: unknown[] = [];
  const skillMds: string[] = [];

  for (const file of snapshot.files) {
    if (!isDeclarationFile(file.path)) {
      continue;
    }
    const content = await deps.readTextFile({ snapshot, filePath: file.path }).catch(() => null);
    if (content === null) {
      return {
        ok: false,
        reason: 'unsupported',
        findings: [],
        unsafePaths: [],
        error: `无法读取声明文件 ${file.path}`,
      };
    }
    const base = getBaseName(file.path);
    if (base === 'skill.md') {
      skillMds.push(content);
      continue;
    }
    const parsed = parseJsonSafe(content);
    if (parsed === null) {
      return {
        ok: false,
        reason: 'unsupported',
        findings: [],
        unsafePaths: [],
        error: `声明文件非合法 JSON ${file.path}`,
      };
    }
    if (base === 'package.json') {
      packageJson.push(parsed);
    } else {
      manifestJson.push(parsed);
    }
  }

  const gate = evaluateSkillPackageGate({ files, packageJson, manifestJson, skillMds });
  if (gate.findings.length > 0 && !approveScripts) {
    return {
      ok: false,
      reason: 'scripts-require-approval',
      findings: gate.findings,
      unsafePaths: [],
      snapshot,
    };
  }
  return { ok: true, reason: 'ok', findings: gate.findings, unsafePaths: [], snapshot };
}

/** 合并两批命中项（同来源同类型去重） */
function mergeFindings(
  first: readonly SkillScriptFinding[],
  second: readonly SkillScriptFinding[],
): SkillScriptFinding[] {
  const unique = new Map<string, SkillScriptFinding>();
  for (const finding of [...first, ...second]) {
    unique.set(`${finding.kind}:${finding.path}`, finding);
  }
  return [...unique.values()];
}

/** 比较预检清单与落盘摘要，返回缺失或摘要不一致的文件 */
export function diffClawhubDigests(
  inspected: readonly ClawhubInspectEntry[],
  actual: readonly ClawhubDigestEntry[],
): string[] {
  const actualMap = new Map(
    actual.map((entry) => [entry.path.replace(/\\/g, '/'), entry.sha256.toLowerCase()]),
  );
  const mismatched: string[] = [];
  for (const file of inspected) {
    const expected = file.sha256?.trim().toLowerCase();
    if (!expected) {
      continue;
    }
    const key = file.path.replace(/\\/g, '/');
    if (actualMap.get(key) !== expected) {
      mismatched.push(file.path);
    }
  }
  return mismatched;
}

/** 生成预检失败文案 */
function buildPreflightMessage(result: ClawhubPreflightResult): string {
  switch (result.reason) {
    case 'unsupported':
      return `ClawHub CLI 无法预检技能包，已拒绝执行（unsupported）：${result.error ?? 'unknown'}`;
    case 'unsafe-path':
      return `技能包含不安全路径，已拒绝安装：${result.unsafePaths.join(', ')}`;
    case 'scripts-require-approval': {
      const list = result.findings.slice(0, 5).map((item) => item.path).join(', ');
      return `技能包含脚本、命令或安装钩子，需用户显式批准后再安装：${list}`;
    }
    default:
      return `ClawHub 技能预检失败：${result.error ?? 'unknown'}`;
  }
}

/** 执行完整安装门禁：预检 → 安装 → 落盘扫描 → 完整性比对 → 回滚 */
export async function runClawhubInstallGate(
  deps: ClawhubInstallGateDeps,
  approveScripts: boolean,
): Promise<ClawhubInstallGateResult> {
  const preflight = await preflightClawhubSkill(deps, approveScripts);
  if (!preflight.ok || !preflight.snapshot) {
    throw new ClawhubGateError(
      preflight.reason === 'ok' ? 'unsupported' : preflight.reason,
      buildPreflightMessage(preflight),
    );
  }
  const snapshot = preflight.snapshot;

  try {
    await deps.install(snapshot);
    const scan = await deps.scanInstalled();
    const unsafePaths = [...new Set([...preflight.unsafePaths, ...scan.unsafePaths])];
    if (!scan.ok || unsafePaths.length > 0) {
      throw new ClawhubGateError(
        'unsafe-path',
        `技能包含不安全路径，已拒绝安装：${unsafePaths.join(', ') || scan.error || 'unknown'}`,
      );
    }
    const findings = mergeFindings(preflight.findings, scan.findings);
    if (findings.length > 0 && !approveScripts) {
      const list = findings.slice(0, 5).map((item) => item.path).join(', ');
      throw new ClawhubGateError(
        'scripts-require-approval',
        `技能包含脚本、命令或安装钩子，需用户显式批准后再安装：${list}`,
      );
    }
    const mismatched = await deps.verifyIntegrity(snapshot);
    if (mismatched.length > 0) {
      throw new ClawhubGateError(
        'integrity-mismatch',
        `技能包完整性校验失败：${mismatched.slice(0, 5).join(', ')}`,
      );
    }
    await deps.finalize(snapshot);
    return { findings, unsafePaths };
  } catch (error) {
    await deps.rollback().catch(() => undefined);
    throw error;
  }
}
