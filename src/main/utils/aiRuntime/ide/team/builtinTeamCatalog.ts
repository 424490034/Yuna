/**
 * builtinTeamCatalog — 内置团队专家目录（resources/team-experts/*.md）
 *
 * 文件格式：frontmatter（id/name/roleType/summary/category/assignmentKey）+ 正文（systemPrompt）。
 * 目录扫描位置与 skills 同款双候选：process.resourcesPath/resources 与 app.getAppPath()/resources。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { aiLogger } from '../../../logger';

/** 内置专家摘要（渲染层 BuiltinTeamExpertSummary 契约同构） */
export interface BuiltinTeamExpertSummary {
  /** 专家 id */
  id: string;
  /** 专家名 */
  name: string;
  /** 角色类型 */
  roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
  /** 分派键 */
  assignmentKey: string;
  /** 摘要 */
  summary?: string;
  /** 分类 */
  category: string;
  /** 相对路径（resources/team-experts/<file>） */
  sourceRelPath: string;
}

/** 内置专家完整定义（含 systemPrompt，编排器消费） */
export interface BuiltinTeamExpertDef extends BuiltinTeamExpertSummary {
  /** 专家 system prompt（md 正文） */
  systemPrompt: string;
}

/** 目录扫描结果 */
export interface BuiltinTeamCatalog {
  /** 资源目录（双候选命中项；未命中返回 app.getAppPath()/resources/team-experts 兜底路径） */
  repoPath: string;
  /** 专家定义列表 */
  experts: BuiltinTeamExpertDef[];
  /** 错误（目录不可读时） */
  error: string | null;
}

/** 内置专家目录名 */
const TEAM_EXPERTS_DIR = 'team-experts';

/** frontmatter 字段宽松提取（--- 包围的 key: value） */
function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) {
    return { meta: {}, body: raw.trim() };
  }
  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) {
      meta[key] = value;
    }
  }
  return { meta, body: match[2].trim() };
}

/** roleType 宽松解析（未知回退 custom） */
function toRoleType(raw: unknown): BuiltinTeamExpertSummary['roleType'] {
  const value = String(raw ?? '').trim();
  const valid: BuiltinTeamExpertSummary['roleType'][] = [
    'team_lead',
    'frontend',
    'backend',
    'qa',
    'reviewer',
    'custom',
  ];
  return valid.includes(value as BuiltinTeamExpertSummary['roleType'])
    ? (value as BuiltinTeamExpertSummary['roleType'])
    : 'custom';
}

/** 资源目录双候选（打包 asar 与开发源码树） */
function resolveCatalogRoots(): string[] {
  const roots: string[] = [];
  try {
    roots.push(join(process.resourcesPath, 'resources', TEAM_EXPERTS_DIR));
  } catch {
    /* resourcesPath 不可用时跳过 */
  }
  try {
    roots.push(join(app.getAppPath(), 'resources', TEAM_EXPERTS_DIR));
  } catch {
    /* app 未就绪时跳过 */
  }
  return roots;
}

/**
 * 扫描单个候选目录下的内置团队专家定义（目录不可读返回 null，继续尝试下一候选）
 * @param root 目录绝对路径
 */
function readCatalogFromRoot(root: string): BuiltinTeamCatalog | null {
  let files: string[];
  try {
    files = readdirSync(root).filter((f) => f.toLowerCase().endsWith('.md')).sort();
  } catch {
    return null;
  }
  const experts: BuiltinTeamExpertDef[] = [];
  for (const file of files) {
    try {
      const raw = readFileSync(join(root, file), 'utf-8');
      const { meta, body } = parseFrontmatter(raw);
      const id = meta.id || file.replace(/\.md$/i, '');
      const name = meta.name || id;
      experts.push({
        id,
        name,
        roleType: toRoleType(meta.roleType),
        assignmentKey: meta.assignmentKey || id,
        ...(meta.summary ? { summary: meta.summary } : {}),
        category: meta.category || 'builtin',
        sourceRelPath: `${TEAM_EXPERTS_DIR}/${file}`,
        systemPrompt: body,
      });
    } catch (err) {
      aiLogger.warn(
        `[ide-team] 内置专家文件读取失败: ${file}, error=${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return { repoPath: root, experts, error: null };
}

/**
 * 同步扫描内置团队专家目录（运行时编排消费；目录小，与设置面板异步版结果一致）
 * @returns 目录扫描结果（目录缺失时 experts 为空、error 说明）
 */
export function scanBuiltinTeamCatalogSync(): BuiltinTeamCatalog {
  const roots = resolveCatalogRoots();
  const fallbackRoot = roots[roots.length - 1] ?? TEAM_EXPERTS_DIR;
  for (const root of roots) {
    const result = readCatalogFromRoot(root);
    if (result) {
      return result;
    }
  }
  return {
    repoPath: fallbackRoot,
    experts: [],
    error: `内置团队专家目录不存在或为空: ${fallbackRoot}`,
  };
}

/**
 * 扫描内置团队专家目录（设置面板 RPC 消费；内部复用同步扫描）
 * @returns 目录扫描结果（目录缺失时 experts 为空、error 说明）
 */
export async function scanBuiltinTeamCatalog(): Promise<BuiltinTeamCatalog> {
  return scanBuiltinTeamCatalogSync();
}

/** 渲染层 team:getBuiltinCatalog 响应载荷 */
export type BuiltinTeamCatalogPayload =
  | {
      ok: true;
      repoPath: string;
      experts: BuiltinTeamExpertSummary[];
      loadedAt: number;
    }
  | {
      ok: false;
      repoPath: string;
      experts: BuiltinTeamExpertSummary[];
      error: string;
      loadedAt: number;
    };

/** 构建渲染层 catalog 响应（剥离 systemPrompt） */
export async function getBuiltinCatalogPayload(): Promise<BuiltinTeamCatalogPayload> {
  const catalog = await scanBuiltinTeamCatalog();
  const experts: BuiltinTeamExpertSummary[] = catalog.experts.map((e) => ({
    id: e.id,
    name: e.name,
    roleType: e.roleType,
    assignmentKey: e.assignmentKey,
    ...(e.summary ? { summary: e.summary } : {}),
    category: e.category,
    sourceRelPath: e.sourceRelPath,
  }));
  const loadedAt = Date.now();
  return catalog.error
    ? { ok: false, repoPath: catalog.repoPath, experts, error: catalog.error, loadedAt }
    : { ok: true, repoPath: catalog.repoPath, experts, loadedAt };
}
