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
    if (provider === 'claude-plugins' && source.origin !== undefined && source.origin !== 'claude') return true;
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
