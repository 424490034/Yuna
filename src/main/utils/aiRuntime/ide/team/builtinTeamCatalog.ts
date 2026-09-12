/**
 * builtinTeamCatalog — 内置团队专家目录
 *
 * 主目录：resources/builtin-team/agency-agents（agency-agents 全量角色仓库，MIT），
 * 递归扫描分类子目录，frontmatter（name/description）+ 正文（systemPrompt），
 * 角色分类与分派键映射后供编排器/设置面板消费。
 * 回退目录：resources/team-experts/*.md（旧版 5 角色手写目录，主目录缺失时兜底）。
 * 同步脚本：scripts/sync-builtin-team-repo.mjs。
 */
import { readdirSync, readFileSync, existsSync, statSync, type Dirent } from 'node:fs';
import { join, dirname, basename, relative } from 'node:path';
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
  /** 相对路径（resources/builtin-team/agency-agents/<category>/<file>） */
  sourceRelPath: string;
}

/** 内置专家完整定义（含 systemPrompt，编排器消费） */
export interface BuiltinTeamExpertDef extends BuiltinTeamExpertSummary {
  /** 专家 system prompt（md 正文） */
  systemPrompt: string;
}

/** 目录扫描结果 */
export interface BuiltinTeamCatalog {
  /** 资源目录（双候选命中项；未命中返回兜底路径） */
  repoPath: string;
  /** 专家定义列表 */
  experts: BuiltinTeamExpertDef[];
  /** 错误（目录不可读时） */
  error: string | null;
}

/** agency-agents 主目录（相对 resources 根） */
const BUNDLED_BUILTIN_TEAM_DIR = join('builtin-team', 'agency-agents');

/** 旧版内置专家目录名（回退用） */
const TEAM_EXPERTS_DIR = 'team-experts';

/** 主目录递归扫描跳过目录（与 agency-agents 仓库约定一致） */
const SCAN_SKIP_DIRS = new Set([
  '.git',
  '.github',
  'examples',
  'integrations',
  'node_modules',
  'scripts',
]);

/** 解析后的 agency-agents 专家文档 */
interface ParsedBuiltinAgentDoc {
  /** frontmatter name（专家名） */
  name: string;
  /** frontmatter description（摘要） */
  description: string;
  /** 正文（systemPrompt） */
  body: string;
  /** 分类（相对根的父目录 posix 路径） */
  category: string;
  /** 相对根路径（posix） */
  sourceRelPath: string;
  /** 去扩展名相对键（id slug 源） */
  sourceKey: string;
  /** 文件名（去扩展名） */
  baseName: string;
}

/** frontmatter 字段宽松提取（--- 包围的 key: value；值剥离首尾引号） */
function parseFrontmatterDocument(raw: string): { meta: Record<string, string>; body: string } | null {
  if (!raw.startsWith('---')) {
    return null;
  }
  const endMarker = '\n---';
  const end = raw.indexOf(endMarker, 3);
  if (end < 0) {
    return null;
  }
  const rawMeta = raw.slice(3, end).trim();
  const body = raw.slice(end + endMarker.length).trim();
  const meta: Record<string, string> = {};
  for (const line of rawMeta.split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    meta[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body };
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
function resolveResourceRoots(relDir: string): string[] {
  const roots: string[] = [];
  try {
    roots.push(join(process.resourcesPath, 'resources', relDir));
  } catch {
    /* resourcesPath 不可用时跳过 */
  }
  try {
    roots.push(join(app.getAppPath(), 'resources', relDir));
  } catch {
    /* app 未就绪时跳过 */
  }
  return roots;
}

/** slug 化（非字母数字折叠为下划线，去首尾） */
function slugify(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, '/');
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

/** 主目录候选（第一个存在的目录；都缺失时返回开发树候选便于报错定位） */
function resolveAgencyAgentsRoot(): string {
  const candidates = resolveResourceRoots(BUNDLED_BUILTIN_TEAM_DIR);
  return candidates.find((candidate) => isExistingDirectory(candidate)) ?? candidates[candidates.length - 1];
}

/** 递归枚举 markdown 文件（跳过噪音目录） */
function listMarkdownFiles(root: string, currentDir = root): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SCAN_SKIP_DIRS.has(entry.name)) {
        continue;
      }
      files.push(...listMarkdownFiles(root, join(currentDir, entry.name)));
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push(join(currentDir, entry.name));
    }
  }
  return files;
}

/** 解析 agency-agents 单个专家文档（name/description/body 缺一不可） */
function readBuiltinAgentDocs(repoPath: string): ParsedBuiltinAgentDoc[] {
  const docs: ParsedBuiltinAgentDoc[] = [];
  for (const fullPath of listMarkdownFiles(repoPath)) {
    let raw = '';
    try {
      raw = readFileSync(fullPath, 'utf-8');
    } catch (err) {
      aiLogger.warn(
        `[ide-team] 内置专家文件读取失败: ${fullPath}, error=${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }
    const parsed = parseFrontmatterDocument(raw);
    if (!parsed) {
      continue;
    }
    const name = String(parsed.meta.name ?? '').trim();
    const description = String(parsed.meta.description ?? '').trim();
    const body = String(parsed.body ?? '').trim();
    if (!name || !description || !body) {
      continue;
    }
    const relPath = toPosixPath(relative(repoPath, fullPath));
    docs.push({
      name,
      description,
      body,
      category: toPosixPath(dirname(relPath)),
      sourceRelPath: relPath,
      sourceKey: relPath.replace(/\.md$/i, ''),
      baseName: basename(relPath, '.md'),
    });
  }
  return docs;
}

/** 角色分类（核心五角色按文件名锚定；testing/qa 语义词归 qa；其余 custom） */
function classifyBuiltinRole(doc: ParsedBuiltinAgentDoc): BuiltinTeamExpertSummary['roleType'] {
  if (doc.baseName === 'agents-orchestrator') {
    return 'team_lead';
  }
  if (doc.baseName === 'engineering-frontend-developer') {
    return 'frontend';
  }
  if (doc.baseName === 'engineering-backend-architect') {
    return 'backend';
  }
  if (doc.baseName === 'engineering-code-reviewer' || doc.baseName === 'testing-reality-checker') {
    return 'reviewer';
  }
  if (
    doc.category.startsWith('testing') ||
    doc.baseName.includes('qa') ||
    doc.baseName.includes('tester') ||
    /\bqa\b|tester|testing/i.test(doc.name)
  ) {
    return 'qa';
  }
  return 'custom';
}

/** 首选分派键（核心五角色固定锚定，其余 slug 化文件名） */
function preferredAssignmentKey(doc: ParsedBuiltinAgentDoc): string {
  switch (doc.baseName) {
    case 'agents-orchestrator':
      return 'team_lead';
    case 'engineering-frontend-developer':
      return 'frontend';
    case 'engineering-backend-architect':
      return 'backend';
    case 'engineering-code-reviewer':
      return 'code_reviewer';
    case 'testing-reality-checker':
      return 'reality_checker';
    default:
      return slugify(doc.baseName);
  }
}

/** 角色排序权重（lead → 前端 → 后端 → qa → 评审 → 自定义） */
const ROLE_ORDER: Record<BuiltinTeamExpertSummary['roleType'], number> = {
  team_lead: 0,
  frontend: 1,
  backend: 2,
  qa: 3,
  reviewer: 4,
  custom: 5,
};

/** 由 agency-agents 文档集构建专家列表（分派键去重 + 角色权重排序） */
function buildAgencyAgentsExperts(repoPath: string): BuiltinTeamExpertDef[] {
  const docs = readBuiltinAgentDocs(repoPath);
  const usedAssignmentKeys = new Set<string>();
  const experts = docs.map((doc) => {
    const roleType = classifyBuiltinRole(doc);
    let assignmentKey = preferredAssignmentKey(doc);
    if (usedAssignmentKeys.has(assignmentKey)) {
      assignmentKey = slugify(doc.sourceKey);
    }
    usedAssignmentKeys.add(assignmentKey);
    return {
      id: `builtin-${slugify(doc.sourceKey)}`,
      name: doc.name,
      roleType,
      assignmentKey,
      summary: doc.description,
      category: doc.category,
      sourceRelPath: doc.sourceRelPath,
      systemPrompt: doc.body,
    };
  });
  return experts.sort((left, right) => {
    const roleDiff = ROLE_ORDER[left.roleType] - ROLE_ORDER[right.roleType];
    if (roleDiff !== 0) {
      return roleDiff;
    }
    return left.name.localeCompare(right.name);
  });
}

/**
 * 扫描旧版 team-experts 目录（回退路径；目录不可读返回 null）
 * @param root 目录绝对路径
 */
function readLegacyCatalogFromRoot(root: string): BuiltinTeamCatalog | null {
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
      const parsed = parseFrontmatterDocument(raw);
      const meta = parsed?.meta ?? {};
      const body = parsed?.body ?? raw.trim();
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
 * 同步扫描内置团队专家目录（运行时编排消费）
 * 优先 agency-agents 主目录（全量角色）；缺失/为空时回退旧版 team-experts 目录
 * @returns 目录扫描结果（双目录均缺失时 experts 为空、error 说明）
 */
export function scanBuiltinTeamCatalogSync(): BuiltinTeamCatalog {
  const agencyRoot = resolveAgencyAgentsRoot();
  if (isExistingDirectory(agencyRoot)) {
    const experts = buildAgencyAgentsExperts(agencyRoot);
    if (experts.length > 0) {
      return { repoPath: agencyRoot, experts, error: null };
    }
    aiLogger.warn('[ide-team] agency-agents 目录无可加载专家，回退旧版 team-experts 目录');
  }
  const legacyRoots = resolveResourceRoots(TEAM_EXPERTS_DIR);
  const fallbackRoot = legacyRoots[legacyRoots.length - 1] ?? TEAM_EXPERTS_DIR;
  for (const root of legacyRoots) {
    const result = readLegacyCatalogFromRoot(root);
    if (result && result.experts.length > 0) {
      return result;
    }
  }
  return {
    repoPath: fallbackRoot,
    experts: [],
    error: `内置团队专家目录不存在或为空: ${agencyRoot} / ${fallbackRoot}`,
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
