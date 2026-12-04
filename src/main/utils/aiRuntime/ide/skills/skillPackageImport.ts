/**
 * skillPackageImport — 技能包导入（zip/文件夹）检查与安装
 *
 * 全局：~/.yuna/skills/<slug>/（本项目自有全局技能库）
 * 工作区：<workspaceRoot>/.yuna/skills/<slug>/
 * 支持多技能包（zip 内多个子目录各含 SKILL.md）、冲突检测、覆盖安装（复用 SkillInstaller 备份回滚）
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractZipWithUnzip } from '../../skills/SkillService';
import { skillInstaller } from '../../skills/SkillInstaller';
import { parseSkillMdFile } from '../../skills/SkillMetadataParser';
import {
  checkPackageIntegrity,
  scanDirectoryArtifacts,
  scanZipArtifacts,
  type SkillPackageScanResult,
} from './skillScriptGate';
import type { SkillScriptFinding } from './skillScriptGateCore';

// info 日志出口（错误/信息/告警统一走 console，主进程 stdout 可采集）
const aiLogger = {
  error: (...args: unknown[]) => console.error(...args),
  info: (...args: unknown[]) => console.log(...args),
  warn: (...args: unknown[]) => console.warn(...args),
};

export interface SkillPackageEntry {
  slug: string;
  name: string;
  description: string;
  relPath: string;
}

export interface InspectResult {
  ok: boolean;
  skills: SkillPackageEntry[];
  error?: string;
  /** 包内是否包含脚本/命令/安装钩子，需要用户显式批准 */
  requiresApproval: boolean;
  /** 脚本/命令/安装钩子命中项 */
  findings: SkillScriptFinding[];
}

export interface InstallSkillRef {
  slug: string;
  relPath: string;
}

export interface InstallRequest {
  source: 'zip' | 'directory';
  path: string;
  scope: 'global' | 'workspace';
  skills: InstallSkillRef[];
  overwrite: boolean;
  workspaceRoot?: string | null;
  /** 用户已显式批准安装包内脚本/命令/安装钩子 */
  approveScripts?: boolean;
  /** 预期完整性 SRI（提供即校验，失败拒绝安装） */
  expectedIntegrity?: string;
}

export interface InstallResult {
  ok: boolean;
  installed: string[];
  conflicts: string[];
  failed: Array<{ slug: string; error: string }>;
  /** 包内是否需要脚本安装审批 */
  requiresApproval: boolean;
  /** 脚本/命令/安装钩子命中项 */
  findings: SkillScriptFinding[];
}

function hasSkillMd(dir: string): boolean {
  for (const name of ['SKILL.md', 'skill.md', 'Skill.md']) {
    try {
      if (fs.statSync(path.join(dir, name)).isFile()) return true;
    } catch {
      // info 文件不存在等读取失败：继续检查下一个变体
    }
  }
  return false;
}

function slugify(input: string): string {
  const s = input.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'skill';
}

function findAllSkillDirs(root: string, depth = 0, maxDepth = 5): string[] {
  if (depth > maxDepth) return [];
  // info 根目录自身含 SKILL.md：整包即单技能
  if (hasSkillMd(root)) return [root];
  const results: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.')) continue;
    if (entry.name === 'node_modules') continue;
    const subDir = path.join(root, entry.name);
    if (hasSkillMd(subDir)) {
      results.push(subDir);
      continue;
    }
    results.push(...findAllSkillDirs(subDir, depth + 1, maxDepth));
  }
  return results;
}

function parseSkillEntry(skillDir: string, relPath: string): SkillPackageEntry | null {
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  const meta = parseSkillMdFile(skillMdPath);
  if (!meta) {
    // try to read raw if casing different - parseSkillMdFile checks existence but our hasSkillMd accepts variants; try direct
    try {
      const raw = fs.readFileSync(skillMdPath, 'utf-8');
      // fallback minimal
      const nameMatch = /^---[\s\S]*?name:\s*(.+?)[\r\n]/.exec(raw);
      const descMatch = /^---[\s\S]*?description:\s*(.+?)[\r\n]/.exec(raw);
      const name = nameMatch?.[1]?.trim().replace(/^["']|["']$/g, '') || path.basename(skillDir);
      const slug = slugify(name);
      return { slug, name, description: descMatch?.[1]?.trim().replace(/^["']|["']$/g, '') || '', relPath };
    } catch {
      return null;
    }
  }
  const name = meta.name && meta.name !== 'unknown' ? meta.name : path.basename(skillDir);
  const slug = slugify(name);
  return { slug, name, description: meta.description || '', relPath };
}

async function extractToTemp(source: 'zip' | 'directory', sourcePath: string): Promise<string> {
  const tempDir = path.join(os.tmpdir(), `yuna-skill-import-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await fsp.mkdir(tempDir, { recursive: true });
  if (source === 'directory') {
    // copy directory into tempDir/extracted
    const extracted = path.join(tempDir, 'extracted');
    await fsp.cp(sourcePath, extracted, { recursive: true });
    return extracted;
  }
  // zip
  const extracted = path.join(tempDir, 'extracted');
  await fsp.mkdir(extracted, { recursive: true });
  await extractZipWithUnzip(sourcePath, extracted);
  return extracted;
}

async function cleanupTemp(extractedRoot: string): Promise<void> {
  try {
    const tempBase = path.dirname(extractedRoot);
    await fsp.rm(tempBase, { recursive: true, force: true });
  } catch {
    // best effort
  }
}

/** 规范化扫描失败原因 */
function resolveScanError(scan: SkillPackageScanResult): string {
  if (scan.unsafePaths.length > 0) {
    return 'unsafe-package-path';
  }
  return scan.error ?? 'package-scan-failed';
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

/** 解包前预检结论 */
interface PackagePreflightResult {
  /** 预检是否通过 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 脚本/命令/安装钩子命中 */
  findings: SkillScriptFinding[];
}

/**
 * 解包前预检：zip 先做完整性/路径穿越校验，目录直接扫描路径与制品。
 * 仅用于在写入目标目录之前拒绝明显非法的包。
 */
async function preflightPackage(
  source: 'zip' | 'directory',
  sourcePath: string,
  expectedIntegrity?: string,
): Promise<PackagePreflightResult> {
  try {
    if (source === 'zip') {
      const buffer = await fsp.readFile(sourcePath);
      const integrity = checkPackageIntegrity(buffer, expectedIntegrity);
      if (integrity.status === 'mismatch' || integrity.status === 'invalid') {
        return { ok: false, error: `integrity-${integrity.status}`, findings: [] };
      }
      const scan = await scanZipArtifacts(buffer);
      if (!scan.ok) {
        return { ok: false, error: resolveScanError(scan), findings: scan.findings };
      }
      return { ok: true, findings: scan.findings };
    }
    const scan = await scanDirectoryArtifacts(sourcePath);
    if (!scan.ok) {
      return { ok: false, error: resolveScanError(scan), findings: scan.findings };
    }
    return { ok: true, findings: scan.findings };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      findings: [],
    };
  }
}

export async function inspectSkillPackage(
  source: 'zip' | 'directory',
  sourcePath: string,
): Promise<InspectResult> {
  let extractedRoot: string | null = null;
  try {
    // info 解包前拒绝目录穿越/绝对路径等非法包，避免先落盘再失败
    const preflight = await preflightPackage(source, sourcePath);
    if (!preflight.ok && preflight.error === 'unsafe-package-path') {
      return {
        ok: false,
        skills: [],
        error: preflight.error,
        requiresApproval: preflight.findings.length > 0,
        findings: preflight.findings,
      };
    }
    extractedRoot = await extractToTemp(source, sourcePath);
    const skillDirs = findAllSkillDirs(extractedRoot);
    const skills: SkillPackageEntry[] = [];
    for (const skillDir of skillDirs) {
      // info 根目录即单技能时相对路径为空，统一归一为 '.'，保证检查与安装寻址一致
      const relPath = path.relative(extractedRoot, skillDir).replace(/\\/g, '/') || '.';
      const entry = parseSkillEntry(skillDir, relPath);
      if (entry) skills.push(entry);
    }
    // dedupe by slug keeping first
    const seen = new Set<string>();
    const deduped = skills.filter((s) => {
      if (seen.has(s.slug)) return false;
      seen.add(s.slug);
      return true;
    });
    // info 解包后再扫一次真实目录，覆盖 zip 条目与目录形态的差异
    const extractedScan = await scanDirectoryArtifacts(extractedRoot);
    const findings = mergeFindings(preflight.findings, extractedScan.findings);
    return {
      ok: true,
      skills: deduped,
      requiresApproval: findings.length > 0,
      findings,
    };
  } catch (err) {
    aiLogger.error('[skillPackageImport] inspect failed:', err);
    return {
      ok: false,
      skills: [],
      error: err instanceof Error ? err.message : String(err),
      requiresApproval: false,
      findings: [],
    };
  } finally {
    if (extractedRoot) {
      await cleanupTemp(extractedRoot);
    }
  }
}

function getYunaSkillsRoot(scope: 'global' | 'workspace', workspaceRoot?: string | null): string | null {
  if (scope === 'global') {
    const home = process.env.HOME || process.env.USERPROFILE || os.homedir();
    return path.join(home, '.yuna', 'skills');
  }
  if (scope === 'workspace') {
    if (!workspaceRoot) return null;
    return path.join(workspaceRoot, '.yuna', 'skills');
  }
  return null;
}

export async function installSkillPackage(req: InstallRequest): Promise<InstallResult> {
  const emptyResult = (): InstallResult => ({
    ok: true,
    installed: [],
    conflicts: [],
    failed: [],
    requiresApproval: false,
    findings: [],
  });
  const result = emptyResult();
  let extractedRoot: string | null = null;
  try {
    // info 解包前先做完整性/路径穿越/脚本识别：拒绝时目标目录完全不触碰
    const preflight = await preflightPackage(req.source, req.path, req.expectedIntegrity);
    result.findings = preflight.findings;
    result.requiresApproval = preflight.findings.length > 0;
    if (!preflight.ok) {
      return { ...result, ok: false, failed: [{ slug: '*', error: preflight.error ?? 'package-preflight-failed' }] };
    }
    // info 含脚本/命令/安装钩子时默认拒绝，必须由调用方传入显式批准
    if (result.requiresApproval && req.approveScripts !== true) {
      return { ...result, ok: false, failed: [{ slug: '*', error: 'skill-scripts-require-approval' }] };
    }
    extractedRoot = await extractToTemp(req.source, req.path);
    const destRoot = getYunaSkillsRoot(req.scope, req.workspaceRoot);
    if (!destRoot) {
      return { ...result, ok: false, failed: [{ slug: '*', error: 'missing-workspace-root' }] };
    }
    await fsp.mkdir(destRoot, { recursive: true });

    const selected = req.skills || [];
    if (selected.length === 0) {
      return { ...result, ok: false, failed: [{ slug: '*', error: 'no-skills-selected' }] };
    }

    // collect conflicts
    for (const sel of selected) {
      const destDir = path.join(destRoot, sel.slug);
      try {
        const st = await fsp.stat(destDir);
        if (st.isDirectory()) {
          if (!req.overwrite) {
            result.conflicts.push(sel.slug);
          }
        }
      } catch {
        // doesn't exist, ok
      }
    }
    if (result.conflicts.length > 0 && !req.overwrite) {
      return { ...result, ok: false, installed: [], conflicts: result.conflicts, failed: [] };
    }

    // info 先解析全部选中技能的源目录，任一缺失即整体拒绝，避免前面技能已安装留下半成品
    const skillDirs = findAllSkillDirs(extractedRoot);
    const resolved: Array<{ slug: string; sourceDir: string }> = [];
    for (const sel of selected) {
      let sourceDir: string | null = null;
      for (const sd of skillDirs) {
        // info 根目录单技能同样归一为 '.'，保证安装时能找到源目录
        const rel = path.relative(extractedRoot, sd).replace(/\\/g, '/') || '.';
        if (rel === sel.relPath || path.basename(sd) === sel.slug) {
          sourceDir = sd;
          break;
        }
      }
      if (!sourceDir) {
        result.failed.push({ slug: sel.slug, error: 'skill-source-not-found' });
        continue;
      }
      resolved.push({ slug: sel.slug, sourceDir });
    }
    if (result.failed.length > 0) {
      return { ...result, ok: false };
    }

    // info 记录本次新建的技能目录，任一失败时整体回滚，避免多技能安装留下半成品
    const installedNew: Array<{ slug: string; destDir: string }> = [];
    for (const item of resolved) {
      const destDir = path.join(destRoot, item.slug);
      const existedBefore = await fsp.stat(destDir).then((st) => st.isDirectory()).catch(() => false);
      try {
        // info 覆盖场景由 SkillInstaller 内部做备份回滚，此处无需预删
        await skillInstaller.install(item.sourceDir, destDir);
        result.installed.push(item.slug);
        if (!existedBefore) {
          installedNew.push({ slug: item.slug, destDir });
        }
      } catch (err) {
        result.failed.push({ slug: item.slug, error: err instanceof Error ? err.message : String(err) });
        // info 覆盖失败由 SkillInstaller 自身回滚；本次新建的目录全部清理
        for (const created of installedNew) {
          await fsp.rm(created.destDir, { recursive: true, force: true }).catch(() => undefined);
          const index = result.installed.indexOf(created.slug);
          if (index >= 0) {
            result.installed.splice(index, 1);
          }
        }
        break;
      }
    }
    result.ok = result.failed.length === 0;
    return result;
  } catch (err) {
    aiLogger.error('[skillPackageImport] install failed:', err);
    return {
      ...result,
      ok: false,
      failed: [{ slug: '*', error: err instanceof Error ? err.message : String(err) }],
    };
  } finally {
    if (extractedRoot) {
      await cleanupTemp(extractedRoot);
    }
  }
}
