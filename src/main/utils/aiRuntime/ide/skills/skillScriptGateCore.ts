/**
 * skillScriptGateCore — 技能包脚本/命令/安装钩子识别纯逻辑
 *
 * 口径：
 * - 只做识别不做 IO，调用方依据结论决定是否要求用户显式批准；
 * - 脚本与可执行文件按扩展名、shebang、文件头 magic 识别；
 * - 安装钩子从 package.json、SKILL.md frontmatter 与 manifest.json 声明中提取；
 * - 同时提供包内路径安全判定，供解包前拒绝绝对路径与目录穿越。
 */

/** 风险制品类型 */
export type SkillScriptArtifactKind = 'script' | 'executable' | 'install-hook' | 'command';

/** 风险制品命中项 */
export interface SkillScriptFinding {
  /** 包内相对路径或声明来源 */
  path: string;
  /** 风险类型 */
  kind: SkillScriptArtifactKind;
  /** 命中说明（不携带文件内容） */
  detail: string;
}

/** 门禁扫描文件条目 */
export interface SkillGateFile {
  /** 包内相对路径（POSIX） */
  path: string;
  /** 文件头（用于无扩展名文件识别 shebang / 可执行 magic） */
  head?: string;
}

/** 门禁扫描输入 */
export interface SkillPackageGateInput {
  /** 包内文件列表 */
  files: readonly SkillGateFile[];
  /** package.json 解析结果（可多个） */
  packageJson?: readonly unknown[];
  /** SKILL.md 原文（可多个） */
  skillMds?: readonly string[];
  /** manifest.json 解析结果（可多个） */
  manifestJson?: readonly unknown[];
}

/** 门禁扫描结论 */
export interface SkillPackageGateResult {
  /** 是否必须显式批准才能继续 */
  requiresApproval: boolean;
  /** 命中项 */
  findings: SkillScriptFinding[];
}

/** 脚本扩展名（可被技能运行时或模型终端直接执行） */
const SCRIPT_EXTENSIONS = new Set([
  '.sh', '.bash', '.zsh', '.fish', '.ksh', '.ps1', '.psm1', '.bat', '.cmd',
  '.vbs', '.vbe', '.wsf', '.wsh', '.py', '.pyw', '.rb', '.pl', '.pm', '.php',
  '.lua', '.r', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx',
  '.coffee', '.ahk', '.applescript', '.scpt', '.jar', '.class', '.wasm',
]);

/** 可执行文件扩展名 */
const EXECUTABLE_EXTENSIONS = new Set([
  '.exe', '.com', '.scr', '.msi', '.dll', '.so', '.dylib', '.bin', '.run',
  '.app', '.deb', '.rpm', '.apk', '.dmg', '.pkg',
]);

/** 安装声明关键字（package.json scripts 与清单字段共用） */
const INSTALL_HOOK_KEYS = new Set([
  'preinstall', 'install', 'postinstall', 'prepare', 'setup',
  'preuninstall', 'uninstall', 'postuninstall',
]);

/** 取小写扩展名（无扩展名或点开头文件名返回空串） */
export function getArtifactExtension(filePath: string): string {
  const base = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) {
    return '';
  }
  return base.slice(dot).toLowerCase();
}

/** 判断文件头是否 shebang 脚本 */
function hasShebang(head: string): boolean {
  return head.startsWith('#!');
}

/** 判断文件头是否可执行二进制 magic */
function hasExecutableMagic(head: string): boolean {
  return (
    head.startsWith('MZ') ||
    head.startsWith('\x7fELF') ||
    head.startsWith('\xcf\xfa\xed\xfe') ||
    head.startsWith('\xfe\xed\xfa') ||
    head.startsWith('\xca\xfe\xba\xbe')
  );
}

/** 按路径与文件头识别单个脚本/可执行文件 */
function classifyArtifact(file: SkillGateFile): SkillScriptFinding | null {
  const normalized = file.path.replace(/\\/g, '/');
  const extension = getArtifactExtension(normalized);
  if (EXECUTABLE_EXTENSIONS.has(extension)) {
    return { path: normalized, kind: 'executable', detail: `可执行文件 ${extension}` };
  }
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return { path: normalized, kind: 'script', detail: `脚本文件 ${extension}` };
  }
  if (file.head && hasShebang(file.head)) {
    return { path: normalized, kind: 'script', detail: 'shebang 脚本' };
  }
  if (file.head && hasExecutableMagic(file.head)) {
    return { path: normalized, kind: 'executable', detail: '可执行文件头' };
  }
  return null;
}

/** 判断声明值是否代表“存在内容” */
function isNonEmptyDeclaration(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return true;
  }
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).length > 0;
  }
  return false;
}

/** 记录一条声明型命中 */
function pushDeclarationFinding(params: {
  findings: SkillScriptFinding[];
  source: string;
  key: string;
  kind: SkillScriptArtifactKind;
  detail: string;
  value: unknown;
}): void {
  if (!isNonEmptyDeclaration(params.value)) {
    return;
  }
  params.findings.push({
    path: `${params.source}#${params.key}`,
    kind: params.kind,
    detail: params.detail,
  });
}

/** 从 package.json 解析结果中提取安装钩子与命令入口 */
function collectPackageJsonFindings(raw: unknown, findings: SkillScriptFinding[]): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return;
  }
  const record = raw as Record<string, unknown>;
  const scripts = record.scripts;
  if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
    for (const key of Object.keys(scripts as Record<string, unknown>)) {
      if (INSTALL_HOOK_KEYS.has(key.toLowerCase())) {
        findings.push({
          path: `package.json#scripts.${key}`,
          kind: 'install-hook',
          detail: `声明安装钩子 ${key}`,
        });
      }
    }
  }
  if (isNonEmptyDeclaration(record.bin)) {
    findings.push({ path: 'package.json#bin', kind: 'command', detail: '声明可执行命令入口' });
  }
}

/** 从 manifest 类对象中提取安装钩子、命令与脚本声明 */
function collectManifestFindings(
  raw: unknown,
  source: string,
  findings: SkillScriptFinding[],
): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return;
  }
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const lower = key.toLowerCase();
    const value = record[key];
    if (lower === 'hooks' || INSTALL_HOOK_KEYS.has(lower)) {
      pushDeclarationFinding({
        findings,
        source,
        key,
        kind: 'install-hook',
        detail: `声明安装钩子 ${key}`,
        value,
      });
      continue;
    }
    if (lower === 'commands') {
      pushDeclarationFinding({
        findings,
        source,
        key,
        kind: 'command',
        detail: '声明可执行命令',
        value,
      });
      continue;
    }
    if (lower === 'scripts' || lower === 'bin') {
      pushDeclarationFinding({
        findings,
        source,
        key,
        kind: lower === 'bin' ? 'command' : 'script',
        detail: `声明 ${key} 入口`,
        value,
      });
      continue;
    }
    if (lower === 'entry' && typeof value === 'string') {
      const entryExtension = getArtifactExtension(value);
      if (SCRIPT_EXTENSIONS.has(entryExtension)) {
        findings.push({ path: `${source}#entry`, kind: 'script', detail: '入口指向脚本文件' });
      } else if (EXECUTABLE_EXTENSIONS.has(entryExtension)) {
        findings.push({ path: `${source}#entry`, kind: 'executable', detail: '入口指向可执行文件' });
      }
    }
  }
}

/** 提取 SKILL.md frontmatter 文本（缺失返回 null） */
function extractFrontmatter(raw: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.trimStart());
  return match ? match[1] : null;
}

/** 从 SKILL.md frontmatter 中提取安装钩子、命令与脚本声明 */
function collectSkillMdFindings(raw: string, findings: SkillScriptFinding[]): void {
  const frontmatter = extractFrontmatter(raw);
  if (!frontmatter) {
    return;
  }
  for (const line of frontmatter.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    const key = match[1];
    const lower = key.toLowerCase();
    const value = match[2].trim();
    if (lower === 'hooks' || INSTALL_HOOK_KEYS.has(lower)) {
      findings.push({ path: `SKILL.md#${key}`, kind: 'install-hook', detail: `声明安装钩子 ${key}` });
      continue;
    }
    if (lower === 'commands' || lower === 'bin') {
      findings.push({ path: `SKILL.md#${key}`, kind: 'command', detail: `声明 ${key} 入口` });
      continue;
    }
    if (lower === 'scripts') {
      findings.push({ path: `SKILL.md#${key}`, kind: 'script', detail: '声明 scripts 入口' });
      continue;
    }
    if (lower === 'entry') {
      const entryExtension = getArtifactExtension(value);
      if (SCRIPT_EXTENSIONS.has(entryExtension)) {
        findings.push({ path: 'SKILL.md#entry', kind: 'script', detail: '入口指向脚本文件' });
      } else if (EXECUTABLE_EXTENSIONS.has(entryExtension)) {
        findings.push({ path: 'SKILL.md#entry', kind: 'executable', detail: '入口指向可执行文件' });
      }
    }
  }
}

/** 去重命中项（同一来源同一类型只保留一次） */
function dedupeFindings(findings: readonly SkillScriptFinding[]): SkillScriptFinding[] {
  const unique = new Map<string, SkillScriptFinding>();
  for (const finding of findings) {
    const key = `${finding.kind}:${finding.path}`;
    if (!unique.has(key)) {
      unique.set(key, finding);
    }
  }
  return [...unique.values()];
}

/** 评估技能包是否需要脚本安装审批 */
export function evaluateSkillPackageGate(input: SkillPackageGateInput): SkillPackageGateResult {
  const findings: SkillScriptFinding[] = [];
  for (const file of input.files) {
    const finding = classifyArtifact(file);
    if (finding) {
      findings.push(finding);
    }
  }
  for (const raw of input.packageJson ?? []) {
    collectPackageJsonFindings(raw, findings);
  }
  for (const raw of input.manifestJson ?? []) {
    collectManifestFindings(raw, 'manifest.json', findings);
  }
  for (const raw of input.skillMds ?? []) {
    collectSkillMdFindings(raw, findings);
  }
  const deduped = dedupeFindings(findings);
  return { requiresApproval: deduped.length > 0, findings: deduped };
}

/**
 * 判断包内相对路径是否安全：
 * 拒绝空路径、绝对路径、盘符路径与包含 `..` 段的穿越路径。
 */
export function isSafePackageEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) {
    return false;
  }
  const normalized = entryPath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) {
    return false;
  }
  if (/^[A-Za-z]:/.test(normalized)) {
    return false;
  }
  return !normalized.split('/').some((segment) => segment === '..');
}
