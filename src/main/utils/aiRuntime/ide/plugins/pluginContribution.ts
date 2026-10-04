/**
 * pluginContribution — 插件贡献收集器（skills/commands/agents/MCP server）
 *
 * 纯磁盘扫描逻辑（同步 fs），入参统一对象封装；扫描失败降级为空集合。
 *   skills  → plugin-skill:<contributionKey>:<slug>
 *   agents  → plugin-skill:<contributionKey>:agent:<slug>
 *   commands→ plugin-command:<contributionKey>:<slash>
 *   mcp     → plugin-mcp:<contributionKey>:<serverName>
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  asStringArray,
  firstMarkdownHeading,
  readTextFileSafe,
  relativePluginPath,
  resolvePathWithinRoot,
  stripSimpleFrontmatter,
} from './pluginMarkdown';

/** 插件贡献的 skill 项（形状与渲染层 AgentSkill 契约一致） */
export interface PluginSkillItem {
  /** 唯一 id（plugin-skill: 前缀） */
  id: string;
  /** 展示名（frontmatter name/title 优先） */
  name: string;
  /** 描述（frontmatter description，缺省由来源路径合成） */
  description: string;
  /** 技能标识（目录名小写） */
  slug: string;
  /** 正文内容（超长截断） */
  content: string;
  /** 是否启用（插件贡献恒 true，启停由插件级控制） */
  enabled: boolean;
  /** 来源域 */
  origin: 'user' | 'project';
  /** 包含 SKILL.md 的真实目录 */
  skillBaseDirAbs?: string;
  /** 插件来源展示名 */
  pluginSourceName?: string;
  /** 插件内相对路径（POSIX） */
  pluginSourceRelPath?: string;
  /** 插件真实根目录 */
  pluginRootAbs?: string;
  /** 贡献类型（skill 或 agent） */
  pluginSourceKind?: 'skill' | 'agent';
}

/** 插件贡献的命令项（形状与渲染层 AgentCommand 契约一致） */
export interface PluginCommandItem {
  /** 唯一 id（plugin-command: 前缀） */
  id: string;
  /** 展示名（frontmatter/标题/文件名兜底） */
  name: string;
  /** 描述 */
  description?: string;
  /** 不含前导 / 的命令标识 */
  slash: string;
  /** 命令正文（支持 {{args}}） */
  body: string;
  /** prompt = 正文按需注入的命令说明 */
  invocation?: 'template' | 'prompt';
  /** 来源域 */
  origin: 'user' | 'project';
  /** 命令文件所在目录（解析相对资源用） */
  commandBaseDirAbs?: string;
  /** 插件来源展示名 */
  pluginSourceName?: string;
  /** 插件内相对路径（POSIX） */
  pluginSourceRelPath?: string;
  /** 插件真实根目录 */
  pluginRootAbs?: string;
}

/** 插件贡献的 MCP server 项（渲染层契约形状） */
export interface PluginMcpServerItem {
  /** 唯一 id（plugin-mcp: 前缀） */
  id: string;
  /** server 名称 */
  name: string;
  /** 启用状态（清单 enabled/disabled + override 门控） */
  enabled: boolean;
  /** 传输类型 */
  transport: 'stdio' | 'sse' | 'http';
  /** stdio：可执行命令 */
  command?: string;
  /** stdio：命令参数 */
  args?: string[];
  /** stdio：环境变量 */
  env?: Record<string, string>;
  /** sse/http：服务地址 */
  url?: string;
  /** sse/http：请求头 */
  headers?: Record<string, string>;
  /** 是否自动启动（默认 true） */
  autoStart?: boolean;
  /** 超时（毫秒） */
  timeout?: number;
  /** 插件来源展示名 */
  pluginSourceName?: string;
  /** 声明文件相对路径（POSIX） */
  pluginSourceRelPath?: string;
  /** 插件托管标记（只读来源） */
  pluginManaged?: boolean;
}

/** 插件贡献的 dsh cordis 插件项（代码级贡献，dsh 子进程内加载） */
export interface PluginDshPluginItem {
  /** 唯一 id（plugin-dsh: 前缀） */
  id: string;
  /** 展示名（产物文件名去后缀） */
  name: string;
  /** 来源域 */
  origin: 'user' | 'project';
  /** 入口产物绝对路径（ESM .mjs/.js） */
  entryAbsPath: string;
  /** 插件内相对路径（POSIX） */
  entryRelPath: string;
  /** 插件来源展示名 */
  pluginSourceName?: string;
  /** 插件真实根目录 */
  pluginRootAbs?: string;
}

/** 单插件贡献视图（运行态聚合的基本单元） */
export interface PluginContributionView {
  /** 贡献键（scope:installDir） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 安装目录 */
  installDir: string;
  /** 来源域 */
  scope: 'user' | 'project';
  /** 技能贡献 */
  skills: PluginSkillItem[];
  /** 命令贡献 */
  commands: PluginCommandItem[];
  /** MCP server 贡献 */
  mcpServers: PluginMcpServerItem[];
  /** dsh cordis 插件贡献（代码级；加载需信任门控放行） */
  dshPlugins: PluginDshPluginItem[];
}

/** 收集入参公共字段（对象入参规范） */
interface CollectorBaseParams {
  /** 插件内容根目录 */
  pluginRoot: string;
  /** 来源域 */
  scope: 'user' | 'project';
  /** 插件展示名 */
  pluginName: string;
  /** 贡献键（scope:installDir） */
  contributionKey: string;
}

/** 技能目录收集入参 */
export interface CollectSkillsParams extends CollectorBaseParams {
  /** 技能目录（清单声明路径已解析） */
  dirPath: string;
  /** 贡献类型（skill 固定；agent 收集走独立入口） */
  sourceKind?: 'skill' | 'agent';
}

/** agents 收集入参 */
export interface CollectAgentsParams extends CollectorBaseParams {
  /** 清单声明的 agent 文件路径数组 */
  declaredPaths: string[];
}

/** commands 收集入参 */
export interface CollectCommandsParams extends CollectorBaseParams {
  /** 清单声明的命令文件/目录路径数组 */
  declaredPaths: string[];
}

/** MCP server 收集入参 */
export interface CollectMcpParams extends CollectorBaseParams {
  /** 清单 mcpServers 声明的 JSON 文件路径 */
  declaredPath: string;
}

/** 单条 MCP server 解析入参 */
interface ParseMcpServerParams {
  /** server 名称 */
  serverName: string;
  /** 原始配置对象 */
  rawConfig: unknown;
  /** 贡献键 */
  contributionKey: string;
  /** 插件展示名 */
  pluginName: string;
  /** 声明文件相对路径 */
  sourceRelPath: string;
}

/** 插件展示名推导（codex interface.displayName → meta → 清单名 → 目录名） */
export function pluginDisplayName(params: {
  installDir: string;
  metaName?: string;
  claudeManifestName?: string | null;
  codexManifestName?: string | null;
  codexDisplayName?: string | null;
}): string {
  const codexDisplay = params.codexDisplayName?.trim() || '';
  const manifestName = params.claudeManifestName?.trim() || params.codexManifestName?.trim() || '';
  return codexDisplay || params.metaName?.trim() || manifestName || path.basename(params.installDir);
}

/** 构建贡献键（scope:installDir，统一 POSIX 分隔） */
export function buildContributionKey(scope: 'user' | 'project', installDir: string): string {
  return `${scope}:${path.resolve(installDir).replace(/\\/g, '/')}`;
}

/** 按 slug 合并技能（后者覆盖前者，插件贡献常置于基础项之后；泛型兼容宿主宽松技能形状） */
export function mergeSkillsBySlug<B extends { slug?: string }, O extends { slug?: string }>(
  baseSkills: readonly B[],
  overridingSkills: readonly O[],
): Array<B | O> {
  const map = new Map<string, B | O>();
  for (const skill of baseSkills) {
    const slug = skill.slug?.trim().toLowerCase();
    if (slug) {
      map.set(slug, skill);
    }
  }
  for (const skill of overridingSkills) {
    const slug = skill.slug?.trim().toLowerCase();
    if (slug) {
      map.set(slug, skill);
    }
  }
  return [...map.values()];
}

/** 从单个技能目录读取 SKILL.md 生成贡献项（缺失/空内容跳过） */
function pushSkillFromDirectory(params: CollectSkillsParams, skillDir: string, dirName: string, out: PluginSkillItem[]): void {
  const skillPath = path.join(skillDir, 'SKILL.md');
  const raw = readTextFileSafe(skillPath);
  if (!raw.trim()) {
    return;
  }
  const { body, meta } = stripSimpleFrontmatter(raw);
  const slug = dirName.trim().toLowerCase();
  if (!slug) {
    return;
  }
  out.push({
    id: `plugin-skill:${params.contributionKey}:${slug}`,
    name: meta.name?.trim() || meta.title?.trim() || dirName,
    description: meta.description?.trim() || `Plugin skill from ${relativePluginPath(params.pluginRoot, skillPath)}`,
    slug,
    content: body.trim(),
    enabled: true,
    origin: params.scope,
    skillBaseDirAbs: path.resolve(skillDir),
    pluginSourceName: params.pluginName,
    pluginSourceRelPath: relativePluginPath(params.pluginRoot, skillPath),
    pluginRootAbs: path.resolve(params.pluginRoot),
    pluginSourceKind: params.sourceKind ?? 'skill',
  });
}

/**
 * 解析贡献路径声明：显式声明优先，缺失/空/非数组回退约定目录
 * （Claude 官方插件规范中 skills/commands/agents 声明字段可选，未声明时默认扫描约定目录）
 * @param declared 清单中的声明字段原始值
 * @param fallbackDir 约定目录名（相对插件根，如 'skills'）
 * @returns 相对插件根的路径数组
 */
export function resolveContributionPaths(declared: unknown, fallbackDir: string): string[] {
  const list = asStringArray(declared);
  return list.length > 0 ? list : [fallbackDir];
}

/**
 * 解析 agents 声明：显式声明优先，缺失时回退约定目录 agents/ 下全部 .md 文件（相对插件根）
 * 目录不存在或读取失败返回空数组
 * @param declared 清单中的 agents 声明字段原始值
 * @param pluginRoot 插件内容根（绝对路径）
 * @returns 相对插件根的 .md 文件路径数组
 */
export function resolveAgentPaths(declared: unknown, pluginRoot: string): string[] {
  const list = asStringArray(declared);
  if (list.length > 0) {
    return list;
  }
  const dir = path.join(pluginRoot, 'agents');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return [];
  }
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /\.md$/i.test(f))
      .map((f) => `agents/${f}`);
  } catch {
    return [];
  }
}

/**
 * 收集技能贡献（目录自身 + 一级子目录各识别一份 SKILL.md）
 * 目录不存在或无有效技能返回空数组
 */
export function collectSkillItemsFromDir(params: CollectSkillsParams): PluginSkillItem[] {
  const { dirPath } = params;
  if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return [];
  }
  const out: PluginSkillItem[] = [];
  pushSkillFromDirectory(params, dirPath, path.basename(dirPath), out);
  let childNames: string[] = [];
  try {
    childNames = fs.readdirSync(dirPath);
  } catch {
    return out.sort((a, b) => a.slug.localeCompare(b.slug));
  }
  for (const dirName of childNames) {
    const skillDir = path.join(dirPath, dirName);
    if (!fs.existsSync(skillDir) || !fs.statSync(skillDir).isDirectory()) {
      continue;
    }
    pushSkillFromDirectory(params, skillDir, dirName, out);
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** 收集 agents 贡献（声明路径逐个读取 markdown，frontmatter 提供元数据） */
export function collectAgentItemsFromPaths(params: CollectAgentsParams): PluginSkillItem[] {
  const out: PluginSkillItem[] = [];
  for (const declaredPath of params.declaredPaths) {
    const resolved = resolvePathWithinRoot(params.pluginRoot, declaredPath);
    if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      continue;
    }
    const raw = readTextFileSafe(resolved);
    if (!raw.trim()) {
      continue;
    }
    const { body, meta } = stripSimpleFrontmatter(raw);
    const baseName = path.basename(resolved, path.extname(resolved));
    const slug = (meta.name?.trim() || baseName).trim().toLowerCase();
    if (!slug) {
      continue;
    }
    const title = meta.name?.trim() || firstMarkdownHeading(body) || baseName;
    out.push({
      id: `plugin-skill:${params.contributionKey}:agent:${slug}`,
      name: title,
      description: meta.description?.trim() || `Plugin agent from ${relativePluginPath(params.pluginRoot, resolved)}`,
      slug,
      content: body.trim(),
      enabled: true,
      origin: params.scope,
      skillBaseDirAbs: path.dirname(path.resolve(resolved)),
      pluginSourceName: params.pluginName,
      pluginSourceRelPath: relativePluginPath(params.pluginRoot, resolved),
      pluginRootAbs: path.resolve(params.pluginRoot),
      pluginSourceKind: 'agent',
    });
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** 递归收集命令文件（文件需 .md/.mdc 后缀；目录递归展开） */
function collectCommandFiles(dirOrFile: string): string[] {
  if (!fs.existsSync(dirOrFile)) {
    return [];
  }
  if (fs.statSync(dirOrFile).isFile()) {
    return /\.(md|mdc)$/i.test(dirOrFile) ? [dirOrFile] : [];
  }
  const out: string[] = [];
  for (const entry of fs.readdirSync(dirOrFile, { withFileTypes: true })) {
    const full = path.join(dirOrFile, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectCommandFiles(full));
      continue;
    }
    if (entry.isFile() && /\.(md|mdc)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** 收集命令贡献（清单声明路径（文件或目录）+ 递归扫描，slash 去重） */
export function collectCommandItems(params: CollectCommandsParams): PluginCommandItem[] {
  const seen = new Set<string>();
  const out: PluginCommandItem[] = [];
  for (const declaredPath of params.declaredPaths) {
    const resolved = resolvePathWithinRoot(params.pluginRoot, declaredPath);
    if (!resolved) {
      continue;
    }
    for (const filePath of collectCommandFiles(resolved)) {
      const raw = readTextFileSafe(filePath);
      if (!raw.trim()) {
        continue;
      }
      const { body, meta } = stripSimpleFrontmatter(raw);
      const slash = path.basename(filePath, path.extname(filePath)).trim().replace(/^\//, '');
      if (!slash || seen.has(slash.toLowerCase())) {
        continue;
      }
      seen.add(slash.toLowerCase());
      out.push({
        id: `plugin-command:${params.contributionKey}:${slash.toLowerCase()}`,
        name: meta.name?.trim() || firstMarkdownHeading(body) || slash,
        description: meta.description?.trim(),
        slash,
        body: body.trim(),
        invocation: 'prompt',
        origin: params.scope,
        commandBaseDirAbs: path.dirname(path.resolve(filePath)),
        pluginSourceName: params.pluginName,
        pluginSourceRelPath: relativePluginPath(params.pluginRoot, filePath),
        pluginRootAbs: path.resolve(params.pluginRoot),
      });
    }
  }
  return out.sort((a, b) => a.slash.localeCompare(b.slash));
}

/** 解析单条插件 MCP server 配置（非法/缺关键字段返回 null） */
function parseMcpServerConfig(params: ParseMcpServerParams): PluginMcpServerItem | null {
  const { rawConfig } = params;
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return null;
  }
  const config = rawConfig as Record<string, unknown>;
  const typeRaw = typeof config.type === 'string' ? config.type.trim().toLowerCase() : '';
  const transportRaw = typeof config.transport === 'string' ? config.transport.trim().toLowerCase() : '';
  const transport: PluginMcpServerItem['transport'] =
    typeRaw === 'http' || transportRaw === 'http'
      ? 'http'
      : typeRaw === 'sse' || transportRaw === 'sse'
        ? 'sse'
        : 'stdio';
  const args = Array.isArray(config.args) ? config.args.map((item) => String(item)) : undefined;
  const env =
    config.env && typeof config.env === 'object' && !Array.isArray(config.env)
      ? Object.fromEntries(Object.entries(config.env as Record<string, unknown>).map(([key, value]) => [key, String(value)]))
      : undefined;
  const headers =
    config.headers && typeof config.headers === 'object' && !Array.isArray(config.headers)
      ? Object.fromEntries(
          Object.entries(config.headers as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
        )
      : undefined;
  const command = typeof config.command === 'string' ? config.command.trim() : '';
  const url = typeof config.url === 'string' ? config.url.trim() : '';
  // info stdio 必须有命令；sse/http 必须有地址
  if (transport === 'stdio' && !command) {
    return null;
  }
  if ((transport === 'sse' || transport === 'http') && !url) {
    return null;
  }
  const timeout = typeof config.timeout === 'number' && Number.isFinite(config.timeout) ? config.timeout : undefined;
  return {
    id: `plugin-mcp:${params.contributionKey}:${params.serverName}`,
    name: params.serverName,
    enabled: config.disabled === true ? false : config.enabled !== false,
    transport,
    command: command || undefined,
    args,
    env,
    url: url || undefined,
    headers,
    autoStart: typeof config.autoStart === 'boolean' ? config.autoStart : true,
    timeout,
    pluginSourceName: params.pluginName,
    pluginSourceRelPath: params.sourceRelPath,
    pluginManaged: true,
  };
}

/** 收集插件 MCP server 贡献（mcpServers 声明的 JSON；顶层或 mcpServers 包裹均可） */
export function collectMcpServers(params: CollectMcpParams): PluginMcpServerItem[] {
  const resolved = resolvePathWithinRoot(params.pluginRoot, params.declaredPath);
  if (!resolved) {
    return [];
  }
  let parsed: unknown = null;
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return [];
    }
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '')) as unknown;
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return [];
  }
  const rootObject = parsed as Record<string, unknown>;
  const serversRoot =
    rootObject.mcpServers && typeof rootObject.mcpServers === 'object' && !Array.isArray(rootObject.mcpServers)
      ? (rootObject.mcpServers as Record<string, unknown>)
      : rootObject;
  const out: PluginMcpServerItem[] = [];
  for (const [serverName, rawConfig] of Object.entries(serversRoot)) {
    const config = parseMcpServerConfig({
      serverName,
      rawConfig,
      contributionKey: params.contributionKey,
      pluginName: params.pluginName,
      sourceRelPath: relativePluginPath(params.pluginRoot, resolved),
    });
    if (config) {
      out.push(config);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** 宽松读取清单 skills/commands/agents 声明（透传 asStringArray） */
export { asStringArray };

/** dsh 插件文件后缀（ESM 产物：.mjs / .js） */
const DSH_PLUGIN_FILE_PATTERN = /\.(mjs|js)$/i;

/**
 * dsh cordis 插件契约预检（对照 dsh cordis-plugin-loader unwrapExports 语义）
 * 加载器解包 default 导出，命名导出 name/apply 缺失的模块会在运行时崩溃拖垮会话；
 * yuna 在收集层做轻量源码扫描（非执行），不含 name/apply 命名导出的产物拒绝投影
 */
function looksLikeCordisPlugin(filePath: string): boolean {
  try {
    const source = fs.readFileSync(filePath, 'utf8');
    // info minify/打包产物常见形态：export{name as x} / export const name = / export { name, apply }
    return /\bexport\s*\{[^}]*\bname\b[^}]*\}/.test(source) || /\bexport\s+(?:const|let|var|function)\s+name\b/.test(source);
  } catch {
    return false;
  }
}

/**
 * 收集插件 dsh cordis 插件贡献（声明路径逐个校验，仅接受 .mjs/.js ESM 产物）
 * 代码级贡献（子进程内运行），加载由信任门控（.yuna-plugin.json dshPluginsTrusted）决定
 * @param params.declaredPaths 清单 dshPlugins 声明的相对路径数组
 * @param params 其余字段同其他收集器（对象入参规范）
 */
export function collectDshPluginItems(params: CollectorBaseParams & { declaredPaths: string[] }): PluginDshPluginItem[] {
  const seen = new Set<string>();
  const out: PluginDshPluginItem[] = [];
  for (const declaredPath of params.declaredPaths) {
    const resolved = resolvePathWithinRoot(params.pluginRoot, declaredPath);
    if (!resolved || !DSH_PLUGIN_FILE_PATTERN.test(resolved)) {
      continue;
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      continue;
    }
    // info cordis 契约预检：缺 name 命名导出的产物不投影（fail-soft，避免坏插件拖垮 dsh 启动）
    if (!looksLikeCordisPlugin(resolved)) {
      continue;
    }
    const relPath = relativePluginPath(params.pluginRoot, resolved);
    const dedupeKey = relPath.replace(/\\/g, '/').toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    const baseName = path.basename(resolved, path.extname(resolved));
    out.push({
      id: `plugin-dsh:${params.contributionKey}:${baseName.toLowerCase()}`,
      name: baseName,
      origin: params.scope,
      entryAbsPath: path.resolve(resolved),
      entryRelPath: relPath,
      pluginSourceName: params.pluginName,
      pluginRootAbs: path.resolve(params.pluginRoot),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
