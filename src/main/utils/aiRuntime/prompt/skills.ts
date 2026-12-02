/**
 * skills — 技能生命周期编排：多源发现 → 入场碰撞解决 → 过滤 → 快照。
 *
 * 漏斗顺序：enabled 总开关 → provider×level 开关 → disabled/ignore（raw 名）
 * → 入场碰撞（identical 合并 / 排名裁决 / 命名空间化）→ include（最终名）
 * → manualSkills（命中转 hide）→ 确定性排序。
 * managed（托管）技能发现无条件、入场最末：不被禁用的高优先级同名副本遮蔽。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { makeRe as minimatchMakeRe } from 'minimatch';
import { scanSkillsFromDir, compareSkillOrder, type ScannedSkill } from './skillScan';
import {
  CUSTOM_DIR_PROVIDER_ID,
  SKILLSHARE_PROVIDER_ID,
  resolveCollision,
  skillNamespace,
  type AdmittedBody,
} from './skillCollision';
import {
  MANAGED_SKILLS_PROVIDER_ID,
  isValidManagedSkillName,
  sanitizeManagedDescription,
  type Skill,
  type SkillWarning,
  type LoadSkillsResult,
} from './skillTypes';

/** frontmatter 可见性/渲染通道标记解析结果（hide 管索引可见性；inlineBody 管 user 通道全文注入） */
export interface SkillVisibilityFlags {
  /** true 时不进模型索引，skill:// 仍可寻址 */
  hide?: boolean;
  /** true 时触发正文随本轮 user 消息注入（inline_body 质量契约型） */
  inlineBody?: boolean;
}

/**
 * 技能 frontmatter 可见性/渲染通道标记的唯一解析源：
 * hide 命中 hide / disableModelInvocation / disable-model-invocation 任一；
 * inlineBody 命中 inline_body: true。所有技能 frontmatter 消费方统一经此取标记。
 * @param meta frontmatter 键值（键小写字符串）
 * @returns 标记结果（未命中返回空对象）
 */
export function resolveSkillVisibilityFlags(meta: Record<string, string>): SkillVisibilityFlags {
  const hide =
    meta.hide === 'true' ||
    meta.disablemodelinvocation === 'true' ||
    meta['disable-model-invocation'] === 'true';
  const inlineBody = meta.inline_body === 'true';
  return {
    ...(hide ? { hide: true } : {}),
    ...(inlineBody ? { inlineBody: true } : {}),
  };
}

/** provider 技能来源目录描述 */
export interface SkillSourceDir {
  /** 扫描根目录 */
  dir: string;
  /** provider 标识（与 level 组成 source 标签） */
  provider: string;
  /** 来源层级 */
  level: 'user' | 'project';
  /** 提供方插件名（命名空间推导优先取用） */
  pluginName?: string;
  /** 插件技能包裹根（资源访问包裹校验根） */
  containRoot?: string;
  /** 来源 origin（插件来源门控用，如 claude） */
  origin?: string;
  /** 根级 SKILL.md 也作为单技能收录（插件 manifest 声明目录形态） */
  includeSelf?: boolean;
}

/** 祖先目录遍历深度上限（防异常盘符结构无限上溯） */
const SKILL_ANCESTOR_MAX_DEPTH = 64;

/** 路径规范化比较形态（Windows 大小写不敏感） */
function normalizePathForCompare(input: string): string {
  const resolved = path.resolve(input).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 收集工作区祖先目录（含工作区根，由近及远）：
 * 遇到用户主目录或 git 根（含 .git 目录/文件）即停，最多 64 层。
 * @param root 工作区根
 * @param home 用户主目录（缺省取 os.homedir）
 * @returns 祖先目录绝对路径（最近在前）
 */
export async function collectSkillAncestorRoots(
  root: string,
  home: string = os.homedir(),
): Promise<string[]> {
  const homeKey = normalizePathForCompare(home);
  const out: string[] = [];
  let current = path.resolve(root);
  for (let depth = 0; depth < SKILL_ANCESTOR_MAX_DEPTH; depth += 1) {
    out.push(current);
    const key = normalizePathForCompare(current);
    if (key === homeKey) break;
    // info .git 为目录或文件（worktree）均视为仓库根，祖先发现止步于仓库根
    try {
      await fs.stat(path.join(current, '.git'));
      break;
    } catch {
      // info 无 .git：继续上溯
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return out;
}

/** 技能来源表构建选项 */
export interface SkillSourceTableOptions {
  /** 工作区根 */
  root: string;
  /** 用户主目录（测试可注入） */
  home?: string;
  /** 设置域自定义技能目录（~ 展开由 loadSkills 负责） */
  customDirectories?: readonly string[];
  /** 额外来源（宿主运行态根，如预装技能目录） */
  extraSources?: readonly SkillSourceDir[];
  /** 是否读取 Claude marketplace 插件注册表 */
  includeClaudeMarketplace?: boolean;
  /** 受管技能目录（缺省 <root>/.yuna/managed-skills） */
  managedSkillsDir?: string;
  /** skillshare 包存储根（缺省 <home>/.yuna/skillshare） */
  skillshareStoreDir?: string;
}

/** 技能来源表构建结论 */
export interface SkillSourceTable {
  /** provider 来源目录（数组顺序即入场序） */
  sources: SkillSourceDir[];
  /** 自定义目录（恒胜 provider 的独立裁决面） */
  customDirectories: string[];
}

/**
 * 解析 Claude marketplace 注册表来源：
 * 读取用户级与项目级 installed_plugins.json，按 installPath 展开每个插件的
 * skills 目录（插件 manifest 声明路径 + 约定 skills/ 回退），包裹根为插件安装根。
 * @param root 工作区根
 * @param home 用户主目录
 * @returns 插件技能来源（含包裹根与插件名）
 */
export async function readClaudeMarketplaceSkillSources(
  root: string,
  home: string,
): Promise<SkillSourceDir[]> {
  const registryFiles: Array<{ file: string; level: 'user' | 'project' }> = [
    { file: path.join(home, '.claude', 'plugins', 'installed_plugins.json'), level: 'user' },
    { file: path.join(root, '.claude', 'plugins', 'installed_plugins.json'), level: 'project' },
  ];
  const out: SkillSourceDir[] = [];
  for (const { file, level } of registryFiles) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const plugins = (parsed as { plugins?: unknown }).plugins;
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) continue;
    for (const [pluginId, entries] of Object.entries(plugins as Record<string, unknown>)) {
      if (!Array.isArray(entries)) continue;
      const pluginName = pluginId.includes('@') ? pluginId.slice(0, pluginId.lastIndexOf('@')) : pluginId;
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const installPath = (entry as { installPath?: unknown }).installPath;
        if (typeof installPath !== 'string' || !installPath.trim()) continue;
        const resolvedRoot = path.resolve(installPath);
        let realRoot: string;
        try {
          realRoot = await fs.realpath(resolvedRoot);
        } catch {
          continue;
        }
        const scope = (entry as { scope?: unknown }).scope;
        const sourceLevel: 'user' | 'project' =
          scope === 'project' ? 'project' : level;
        const skillDirs = await resolvePluginSkillDirs(realRoot);
        for (const dir of skillDirs) {
          out.push({
            dir,
            provider: 'claude-plugins',
            level: sourceLevel,
            pluginName,
            containRoot: realRoot,
            origin: 'claude',
            includeSelf: true,
          });
        }
      }
    }
  }
  return out;
}

/** 解析单个插件根下的技能目录（manifest 声明优先，约定 skills/ 回退） */
async function resolvePluginSkillDirs(pluginRoot: string): Promise<string[]> {
  const dirs: string[] = [];
  const seen = new Set<string>();
  const push = (candidate: string): void => {
    const resolved = path.resolve(pluginRoot, candidate);
    const relative = path.relative(pluginRoot, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return;
    const key = normalizePathForCompare(resolved);
    if (seen.has(key)) return;
    seen.add(key);
    dirs.push(resolved);
  };
  for (const manifestDir of ['.claude-plugin', '.omp-plugin']) {
    try {
      const raw = await fs.readFile(path.join(pluginRoot, manifestDir, 'plugin.json'), 'utf8');
      const manifest = JSON.parse(raw) as { skills?: unknown };
      if (typeof manifest.skills === 'string') push(manifest.skills);
      if (Array.isArray(manifest.skills)) {
        for (const value of manifest.skills) {
          if (typeof value === 'string') push(value);
        }
      }
      break;
    } catch {
      // info manifest 缺失/非法：尝试下一个约定目录
    }
  }
  push('skills');
  return dirs;
}

/**
 * 解析 skillshare 锁文件来源：
 * 项目祖先与用户级 skills.lock.json 中锁定的 `@scope/name@version`
 * 从包存储根展开为只读技能目录（包裹根 = 解包目录）。
 * @param ancestors 项目祖先目录（由近及远）
 * @param home 用户主目录
 * @param storeRoot 包存储根
 * @returns skillshare 技能来源
 */
async function readSkillshareSkillSources(
  ancestors: readonly string[],
  home: string,
  storeRoot: string,
): Promise<SkillSourceDir[]> {
  const locks: Array<{ file: string; level: 'user' | 'project' }> = ancestors.map((dir) => ({
    file: path.join(dir, '.yuna', 'skills.lock.json'),
    level: 'project',
  }));
  locks.push({ file: path.join(home, '.yuna', 'skills.lock.json'), level: 'user' });
  const out: SkillSourceDir[] = [];
  for (const { file, level } of locks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const skills = (parsed as { skills?: unknown }).skills;
    if (!skills || typeof skills !== 'object' || Array.isArray(skills)) continue;
    for (const [id, entry] of Object.entries(skills as Record<string, unknown>)) {
      // info 仅接受 @scope/name 包 id 与精确 semver，拒绝路径逃逸
      const slash = id.indexOf('/');
      if (!id.startsWith('@') || slash < 2) continue;
      const scope = id.slice(1, slash);
      const name = id.slice(slash + 1);
      const version =
        entry && typeof entry === 'object' ? (entry as { version?: unknown }).version : undefined;
      if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
        continue;
      }
      const storeDir = path.join(storeRoot, `@${scope}`, name, version);
      let realStoreDir: string;
      try {
        realStoreDir = await fs.realpath(storeDir);
        await fs.access(path.join(realStoreDir, 'SKILL.md'));
      } catch {
        continue;
      }
      out.push({
        dir: realStoreDir,
        provider: SKILLSHARE_PROVIDER_ID,
        level,
        pluginName: name,
        containRoot: realStoreDir,
        includeSelf: true,
      });
    }
  }
  return out;
}

/**
 * 构建标准技能来源表（工作区/用户/兼容生态/插件/自定义目录）：
 * 祖先 walk-up 覆盖 .yuna/.claude/.agent/.agents；单根目录覆盖
 * .codex/.opencode/.github；用户级补齐 codex/agents/opencode 新位置；
 * Claude marketplace 插件按注册表展开；extraSources 由宿主补充。
 * @param options 构建选项
 * @returns provider 来源表与自定义目录
 */
export async function buildSkillSourceTable(
  options: SkillSourceTableOptions,
): Promise<SkillSourceTable> {
  const root = path.resolve(options.root);
  const home = path.resolve(options.home ?? os.homedir());
  const ancestors = await collectSkillAncestorRoots(root, home);
  const sources: SkillSourceDir[] = [];
  const push = (source: SkillSourceDir): void => {
    const key = `${source.provider}\u0000${source.level}\u0000${normalizePathForCompare(source.dir)}`;
    if (sources.some((item) => `${item.provider}\u0000${item.level}\u0000${normalizePathForCompare(item.dir)}` === key)) {
      return;
    }
    sources.push(source);
  };

  // info 祖先 walk-up：原生、claude、agents 目录均由近及远入场
  for (const ancestor of ancestors) {
    push({ dir: path.join(ancestor, '.yuna', 'skills'), provider: 'workspace', level: 'project' });
    push({ dir: path.join(ancestor, '.claude', 'skills'), provider: 'claude', level: 'project' });
    push({ dir: path.join(ancestor, '.agent', 'skills'), provider: 'agents', level: 'project' });
    push({ dir: path.join(ancestor, '.agents', 'skills'), provider: 'agents', level: 'project' });
  }
  // info skillshare 注册表锁定包（项目祖先锁 + 用户锁；authored 技能恒胜）
  for (const source of await readSkillshareSkillSources(
    ancestors,
    home,
    options.skillshareStoreDir ?? path.join(home, '.yuna', 'skillshare'),
  )) {
    push(source);
  }
  // info 受管技能独立库（自动生成产物，入场最末由 loadSkills 单独裁决）
  push({
    dir: options.managedSkillsDir ?? path.join(root, '.yuna', 'managed-skills'),
    provider: MANAGED_SKILLS_PROVIDER_ID,
    level: 'project',
  });
  // info 用户级原生/兼容目录
  push({ dir: path.join(home, '.yuna', 'skills'), provider: 'user', level: 'user' });
  push({ dir: path.join(home, '.claude', 'skills'), provider: 'claude', level: 'user' });
  push({ dir: path.join(home, '.cursor', 'skills'), provider: 'cursor', level: 'user' });
  push({ dir: path.join(home, '.codex', 'skills'), provider: 'codex', level: 'user' });
  push({ dir: path.join(home, '.agent', 'skills'), provider: 'agents', level: 'user' });
  push({ dir: path.join(home, '.agents', 'skills'), provider: 'agents', level: 'user' });
  push({ dir: path.join(home, '.config', 'opencode', 'skills'), provider: 'opencode', level: 'user' });
  push({ dir: path.join(home, '.opencode', 'skill'), provider: 'opencode', level: 'user' });
  push({ dir: path.join(home, '.opencode', 'skills'), provider: 'opencode', level: 'user' });
  // info 单根项目目录（不 walk-up：codex/opencode/github 仅当前根）
  push({ dir: path.join(root, '.cursor', 'skills'), provider: 'cursor', level: 'project' });
  push({ dir: path.join(root, '.codex', 'skills'), provider: 'codex', level: 'project' });
  push({ dir: path.join(root, '.opencode', 'skill'), provider: 'opencode', level: 'project' });
  push({ dir: path.join(root, '.opencode', 'skills'), provider: 'opencode', level: 'project' });
  push({ dir: path.join(root, '.github', 'skills'), provider: 'github', level: 'project' });
  // info Claude marketplace 插件（注册表驱动，包裹根限制资源访问）
  if (options.includeClaudeMarketplace !== false) {
    for (const source of await readClaudeMarketplaceSkillSources(root, home)) {
      push(source);
    }
  }
  for (const source of options.extraSources ?? []) {
    push(source);
  }
  const customDirectories = (options.customDirectories ?? [])
    .filter((dir): dir is string => typeof dir === 'string')
    .map((dir) => dir.trim())
    .filter(Boolean);
  return { sources, customDirectories };
}

/** loadSkills 选项（含 provider×level 细分开关与过滤面） */
export interface LoadSkillsOptions {
  /** provider 目录表（数组顺序即 provider 优先级序） */
  sources?: SkillSourceDir[];
  /** 用户自定义技能目录（provider 固定 custom、层级 user、恒胜 provider） */
  customDirectories?: string[];
  /** 技能总开关（false 直接返回空集） */
  enabled?: boolean;
  /** include 白名单（对最终名匹配；空集全通过） */
  includeSkills?: string[];
  /** exclude 黑名单（对 raw 名匹配；命名空间化别名无法绕过） */
  ignoredSkills?: string[];
  /** manual-only glob（命中 raw 名或最终名 → hide，仅保留显式调用能力） */
  manualSkills?: string[];
  /** 禁用扩展 id 列表（skill:<name> 条目禁用对应技能） */
  disabledExtensions?: string[];
  /** codex user 级来源开关（默认关闭） */
  enableCodexUser?: boolean;
  /** claude user 级来源开关（默认关闭） */
  enableClaudeUser?: boolean;
  /** claude project 级来源开关（默认开启） */
  enableClaudeProject?: boolean;
  /** native user 级来源开关（默认开启） */
  enablePiUser?: boolean;
  /** native project 级来源开关（默认开启） */
  enablePiProject?: boolean;
  /** agents user 级来源开关（默认开启） */
  enableAgentsUser?: boolean;
  /** agents project 级来源开关（默认开启） */
  enableAgentsProject?: boolean;
  /** 其余 provider 的 user 级 opt-in 门控表（provider → 是否启用；缺省视为未开启） */
  userSourceOptIns?: Record<string, boolean>;
}

/** 进程级技能快照（skill:// 协议 handler 读取） */
let activeSkills: readonly Skill[] = [];

/**
 * 读取进程级技能快照。
 * @returns 当前会话装载的技能列表
 */
export function getActiveSkills(): readonly Skill[] {
  return activeSkills;
}

/** 替换进程级技能快照（每个顶层会话装载完成后调用） */
export function setActiveSkills(value: readonly Skill[]): void {
  activeSkills = value;
}

/** 清空进程级技能快照（仅测试使用） */
export function resetActiveSkillsForTests(): void {
  activeSkills = [];
}

/**
 * 判定 name 是否已被某条非托管（authored）活跃技能占用。
 * 托管技能入场最末且同名 authored 存在时被静默丢弃，
 * 写入前据此拒绝占用注定不可见的名字。
 * @param name 待判定名称
 */
export function isNameClaimedByAuthoredSkill(name: string): boolean {
  return getActiveSkills().some(
    (skill) => skill.name === name && skill._source?.provider !== MANAGED_SKILLS_PROVIDER_ID,
  );
}

/** glob 编译缓存（模式级复用） */
const globReCache = new Map<string, RegExp | null>();

/** 编译 glob 匹配正则（模式非法返回 null 不抛出） */
function compileGlob(pattern: string): RegExp | null {
  let compiled = globReCache.get(pattern);
  if (compiled === undefined) {
    // info minimatch v3 makeRe 模式非法时返回 false（不抛异常）
    const built = minimatchMakeRe(pattern, { dot: true });
    compiled = built ? built : null;
    globReCache.set(pattern, compiled);
  }
  return compiled;
}

/** glob 匹配（模式非法返回 false） */
function globMatch(pattern: string, name: string): boolean {
  const compiled = compileGlob(pattern);
  return compiled !== null && compiled.test(name);
}

/** `~` 前缀目录展开到用户主目录 */
function expandTilde(dir: string): string {
  if (dir === '~') return os.homedir();
  if (dir.startsWith('~/') || dir.startsWith('~\\')) {
    return path.join(os.homedir(), dir.slice(2));
  }
  return dir;
}

/**
 * 从全部配置位置装载技能（发现 → 碰撞 → 过滤）。
 * @param options 装载选项
 * @returns 技能列表与警告
 */
export async function loadSkills(options: LoadSkillsOptions = {}): Promise<LoadSkillsResult> {
  const {
    sources = [],
    customDirectories = [],
    enabled = true,
    enableCodexUser = false,
    enableClaudeUser = false,
    enableClaudeProject = true,
    enablePiUser = true,
    enablePiProject = true,
    enableAgentsUser = true,
    enableAgentsProject = true,
    includeSkills = [],
    ignoredSkills = [],
    manualSkills = [],
    disabledExtensions = [],
    userSourceOptIns = {},
  } = options;

  if (!enabled) {
    return { skills: [], warnings: [] };
  }

  /** user 级来源 opt-in 门控（第三方 provider 目录需显式开启） */
  const isUserSourceEnabled = (provider: string): boolean => userSourceOptIns[provider] === true;

  /** provider×level 细分开关判定 */
  function isSourceEnabled(source: { provider: string; level?: string; origin?: string }): boolean {
    const { provider, level } = source;
    // info 托管技能为平台自生能力：第三方来源开关不得静默遮蔽
    if (provider === MANAGED_SKILLS_PROVIDER_ID) return true;
    // info skillshare 为锁文件声明的已安装能力，不受第三方 user opt-in 影响
    if (provider === SKILLSHARE_PROVIDER_ID) return true;
    if (provider === 'codex' && level === 'user') return enableCodexUser || isUserSourceEnabled('codex');
    if (provider === 'claude' && level === 'user') return enableClaudeUser || isUserSourceEnabled('claude');
    if (provider === 'claude' && level === 'project') return enableClaudeProject;
    if (provider === 'native' && level === 'user') return enablePiUser;
    if (provider === 'native' && level === 'project') return enablePiProject;
    if (provider === 'agents' && level === 'user') return enableAgentsUser;
    if (provider === 'agents' && level === 'project') return enableAgentsProject;
    // info openclaw 来源缺省启用（预装技能语义与默认装载一致；显式 false 关闭）
    if (provider === 'openclaw') {
      if (level === 'user') return userSourceOptIns[provider] !== false;
      return true;
    }
    // info 非 claude 来源的外来插件根不适用 claude opt-in 门控
    if (provider === 'claude-plugins') {
      if (source.origin !== undefined && source.origin !== 'claude') return true;
      if (level === 'user') {
        return (
          enableClaudeUser ||
          isUserSourceEnabled('claude') ||
          isUserSourceEnabled('claude-plugins')
        );
      }
      return enableClaudeProject;
    }
    // info github 仅项目级来源：跟随 workspace 能力源，无 user 级 opt-in
    if (provider === 'github') return true;
    if (level === 'user') return isUserSourceEnabled(provider);
    return true;
  }

  /** include 白名单：空集全通过，非空对最终名匹配 */
  function matchesIncludePatterns(name: string): boolean {
    if (includeSkills.length === 0) return true;
    return includeSkills.some((pattern) => globMatch(pattern, name));
  }

  /** exclude 黑名单：空集不排除，非空对 raw 名匹配 */
  function matchesIgnorePatterns(name: string): boolean {
    if (ignoredSkills.length === 0) return false;
    return ignoredSkills.some((pattern) => globMatch(pattern, name));
  }

  const skillMap = new Map<string, Skill>();
  const realPathSet = new Set<string>();
  /** 入场记录（identical 合并依据） */
  const admitted = new Map<string, AdmittedBody>();
  const collisionWarnings: SkillWarning[] = [];
  const disabledSkillNames = new Set(
    disabledExtensions.filter((id) => id.startsWith('skill:')).map((id) => id.slice(6)),
  );

  /**
   * 解析最终名、应用排除过滤并登记入场。
   * include 白名单在全部名字定局后统一执行（入场期过滤会先丢裸名、
   * 使命名空间化候选失去碰撞对象）。raw 名含路径分隔符拒收。
   */
  function admit(
    skill: Skill,
    body: string,
    frontmatter: Record<string, string> | undefined,
    namespace: string,
  ): string | undefined {
    if (/[\\/]/.test(skill.name)) {
      collisionWarnings.push({
        skillPath: skill.filePath,
        message: `Skill name "${skill.name}" contains a path separator, skipping: ${skill.filePath}`,
      });
      return undefined;
    }
    const resolved = resolveCollision(skillMap, admitted, skill, body, frontmatter, namespace);
    if (!resolved) return undefined;
    const { name, warning, dropped, displaced } = resolved;
    if (disabledSkillNames.has(name) || matchesIgnorePatterns(name)) return undefined;

    for (const droppedName of dropped) {
      skillMap.delete(droppedName);
      admitted.delete(droppedName);
      // info 别名已不存在：回撤曾指向它的过时警告
      const stale = collisionWarnings.findIndex((w) => w.message.endsWith(`available as "${droppedName}"`));
      if (stale !== -1) collisionWarnings.splice(stale, 1);
    }
    if (displaced) {
      // info 裸名持有者移位；候选在下方以其裸名覆盖登记
      const displacedSkill = skillMap.get(name);
      const displacedEntry = admitted.get(name);
      if (displacedSkill && displacedEntry) {
        displacedSkill.name = displaced.newName;
        if (!disabledSkillNames.has(displaced.newName) && !matchesIgnorePatterns(displaced.newName)) {
          skillMap.set(displaced.newName, displacedSkill);
          admitted.set(displaced.newName, displacedEntry);
        }
        collisionWarnings.push({ skillPath: displacedSkill.filePath, message: displaced.warning });
      }
    }

    if (warning) collisionWarnings.push({ skillPath: skill.filePath, message: warning });
    const rawName = skill.name;
    skill.name = name;
    skillMap.set(name, skill);
    admitted.set(name, { rawName, body, frontmatter, namespace, filePath: skill.filePath });
    return name;
  }

  /** 扫描条目 → Skill 形状（containRoot 来自来源描述符） */
  function toSkill(capSkill: ScannedSkill, sourceOverride?: string): Skill {
    const meta = capSkill.frontmatter;
    // info 可见性/渲染通道标记统一走 resolveSkillVisibilityFlags（唯一标记解析源）
    const flags = resolveSkillVisibilityFlags(meta);
    const containRoot = containRoots.get(capSkill.path);
    return {
      name: capSkill.name,
      description: typeof meta.description === 'string' ? meta.description : '',
      filePath: capSkill.path,
      baseDir: capSkill.path.replace(/[\\/]SKILL\.md$/, ''),
      source: sourceOverride ?? `${capSkill._source.provider}:${capSkill.level}`,
      ...flags,
      ...(containRoot !== undefined ? { containRoot } : {}),
      _source: capSkill._source,
    };
  }

  // info 预去重全量（同名校验与 managed 无条件可见性的判定基础）；路径 → 包裹根映射
  const scannedAll: ScannedSkill[] = [];
  const containRoots = new Map<string, string>();
  for (const source of sources) {
    const result = await scanSkillsFromDir({
      dir: source.dir,
      providerId: source.provider,
      level: source.level,
      requireDescription: true,
      ...(source.pluginName !== undefined ? { pluginName: source.pluginName } : {}),
      ...(source.origin !== undefined ? { origin: source.origin } : {}),
      ...(source.includeSelf === true ? { includeSelf: true } : {}),
    });
    if (source.containRoot !== undefined) {
      for (const item of result.items) {
        containRoots.set(item.path, source.containRoot);
      }
    }
    scannedAll.push(...result.items);
    collisionWarnings.push(...result.warnings.map((message) => ({ skillPath: source.dir, message })));
  }

  // info 入场名单：排除托管（另行入场）、禁用名、关闭来源与 exclude 命中（raw 名）
  const filteredSkills = scannedAll.filter((capSkill) => {
    if (capSkill._source.provider === MANAGED_SKILLS_PROVIDER_ID) return false;
    if (disabledSkillNames.has(capSkill.name)) return false;
    if (!isSourceEnabled(capSkill._source)) return false;
    return !matchesIgnorePatterns(capSkill.name);
  });

  // info 并行解析真实路径（symlink 去重；失败回退原路径）
  const realPaths = await Promise.all(
    filteredSkills.map(async (capSkill) => {
      try {
        return await fs.realpath(capSkill.path);
      } catch {
        return capSkill.path;
      }
    }),
  );

  for (let i = 0; i < filteredSkills.length; i++) {
    const capSkill = filteredSkills[i];
    const resolvedPath = realPaths[i];
    if (resolvedPath === undefined) continue;
    // info 同一物理文件的重复装载静默跳过
    if (realPathSet.has(resolvedPath)) continue;
    const skill = toSkill(capSkill);
    if (admit(skill, capSkill.content, capSkill.frontmatter, skillNamespace(capSkill)) !== undefined) {
      realPathSet.add(resolvedPath);
    }
  }

  // info custom 目录：恒胜 provider（碰撞裁决面），来源标签固定 custom:user
  const customDirectoryResults = await Promise.all(
    customDirectories.map(async (dir) => {
      const expandedDir = expandTilde(dir);
      const scanResult = await scanSkillsFromDir({
        dir: expandedDir,
        providerId: CUSTOM_DIR_PROVIDER_ID,
        level: 'user',
        requireDescription: true,
      });
      return { expandedDir, scanResult };
    }),
  );

  for (const { expandedDir, scanResult } of customDirectoryResults) {
    for (const capSkill of scanResult.items) {
      if (disabledSkillNames.has(capSkill.name)) continue;
      if (matchesIgnorePatterns(capSkill.name)) continue;
      const skill = toSkill(capSkill, 'custom:user');
      if (admit(skill, capSkill.content, capSkill.frontmatter, skillNamespace(capSkill)) !== undefined) {
        try {
          realPathSet.add(await fs.realpath(capSkill.path));
        } catch {
          realPathSet.add(capSkill.path);
        }
      }
    }
    collisionWarnings.push(
      ...scanResult.warnings.map((message) => ({ skillPath: expandedDir, message })),
    );
  }

  // info 托管技能最末入场（first-wins）：authored 启用名单占用即让位
  const managedCandidates = scannedAll.filter(
    (capSkill) =>
      capSkill._source.provider === MANAGED_SKILLS_PROVIDER_ID &&
      isValidManagedSkillName(capSkill.name) &&
      !disabledSkillNames.has(capSkill.name) &&
      !matchesIgnorePatterns(capSkill.name) &&
      matchesIncludePatterns(capSkill.name),
  );
  const enabledAuthoredNames = new Set(
    scannedAll
      .filter((capSkill) => capSkill._source.provider !== MANAGED_SKILLS_PROVIDER_ID && isSourceEnabled(capSkill._source))
      .map((capSkill) => capSkill.name),
  );
  for (const capSkill of managedCandidates) {
    const resolvedPath = await fs.realpath(capSkill.path).catch(() => capSkill.path);
    if (realPathSet.has(resolvedPath)) continue;
    if (enabledAuthoredNames.has(capSkill.name)) continue;
    // info custom 目录不入扫描全量：此表检查是 custom-dir authored 胜 managed 的唯一否决
    if (skillMap.has(capSkill.name)) continue;
    const rawDescription = typeof capSkill.frontmatter.description === 'string' ? capSkill.frontmatter.description : '';
    skillMap.set(
      capSkill.name,
      toSkill(capSkill),
    );
    const managed = skillMap.get(capSkill.name);
    if (managed) {
      managed.description = sanitizeManagedDescription(rawDescription);
    }
    realPathSet.add(resolvedPath);
  }

  // info include 白名单对最终名统一执行；manual 模式命中（raw 名或最终名）转 hide
  const skills = Array.from(skillMap.values()).filter((skill) => matchesIncludePatterns(skill.name));
  if (manualSkills.length > 0) {
    for (const skill of skills) {
      const rawName = admitted.get(skill.name)?.rawName ?? skill.name;
      if (manualSkills.some((pattern) => globMatch(pattern, rawName) || globMatch(pattern, skill.name))) {
        skill.hide = true;
      }
    }
  }
  // info 确定性排序（提示词稳定性）
  skills.sort((a, b) => compareSkillOrder(a.name, a.filePath, b.name, b.filePath));
  return {
    skills,
    warnings: collisionWarnings,
  };
}
