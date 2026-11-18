/**
 * 技能碰撞解决：命名空间推导与同名冲突裁决。
 *
 * 同 rawName 冲突的优先级（先命中先得裸名）：
 *   1. authored 技能恒胜 registry 安装（skillshare provider）技能；
 *   2. custom 目录技能恒胜 provider 技能；
 *   3. 其余先到者保留裸名。
 * 候选与已注册副本内容完全一致（正文 + frontmatter 深等）→ 静默合并删除；
 * 内容不同 → 候选命名空间化为 `<ns>/<name>`，槽位被占时 `~N` 递增后缀。
 */
import { deepEquals } from './deepEquals';
import type { ScannedSkill } from './skillScan';
import type { Skill } from './skillTypes';

/** custom 目录 provider id（skills.customDirectories 来源） */
export const CUSTOM_DIR_PROVIDER_ID = 'custom';

/** registry 安装（skillshare）provider id */
export const SKILLSHARE_PROVIDER_ID = 'skillshare';

/** 已注册技能的入场记录（identical 合并与位移裁决依据） */
export interface AdmittedBody {
  /** 碰撞前 frontmatter 名（裸名可能自带 ~N 尾标，需显式保留） */
  rawName: string;
  /** 正文 */
  body: string;
  /** frontmatter 元数据（identical 判定与正文一起比对） */
  frontmatter: Record<string, string> | undefined;
  /** 命名空间 */
  namespace: string;
  /** 文件路径 */
  filePath: string;
}

/** 碰撞裁决结果 */
export interface CollisionResolution {
  /** 裁决后的最终名 */
  name: string;
  /** 警告文案（可空） */
  warning?: string;
  /** 被候选同名内容覆盖而冗余移除的已注册名 */
  dropped: string[];
  /** 为候选让位而移位的现裸名持有者 */
  displaced?: { newName: string; warning: string };
}

/**
 * 推导技能命名空间：优先取来源插件名（_source.pluginName），否则路径推导——
 * `skills/` 段的父目录；`___` 三段缓存名取中段（插件名）；无 skills 段时取
 * 技能目录的祖父目录。点开头目录不是有效命名空间，回退 provider 标识；
 * 命名空间经寻址访问，清洗为单 token（非名称字符折叠为 `-`）。
 * @param skill 扫描条目（读 path 与 _source）
 */
export function skillNamespace(skill: Pick<ScannedSkill, 'path' | '_source'>): string {
  let root = skill._source?.pluginName;
  if (root === undefined) {
    const segments = skill.path.split(/[\\/]/);
    const skillsIndex = segments.lastIndexOf('skills');
    // info `<root>/skills/**/SKILL.md` → root；无 skills 段 → 技能目录祖父
    const pathRoot = skillsIndex > 0 ? segments[skillsIndex - 1] : segments[segments.length - 3];
    const cached = pathRoot?.split('___');
    root = cached?.length === 3 ? cached[1] : pathRoot;
  }
  if (!root || root.startsWith('.')) return skill._source?.provider ?? CUSTOM_DIR_PROVIDER_ID;
  const safe = root.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return safe || skill._source?.provider || CUSTOM_DIR_PROVIDER_ID;
}

/**
 * 就同名技能与已注册清单做裁决。
 * - 候选排名高于裸名持有者（authored 胜 installed、custom 胜 provider）：
 *   裸名让位——持有者命名空间化（占位则 ~N 递增），候选取裸名；与候选完全
 *   一致的注册副本直接删除。
 * - 其余情况先到者保留裸名；候选与任一注册副本完全一致 → 静默丢弃
 *   （返回 undefined），不同 → 候选命名空间化。
 * @param skillMap 已注册技能表（最终名 → Skill）
 * @param admitted 已注册入场记录表（最终名 → AdmittedBody）
 * @param candidate 候选技能
 * @param candidateBody 候选正文
 * @param candidateFrontmatter 候选 frontmatter
 * @param namespace 候选命名空间
 */
export function resolveCollision(
  skillMap: Map<string, Skill>,
  admitted: Map<string, AdmittedBody>,
  candidate: Skill,
  candidateBody: string,
  candidateFrontmatter: Record<string, string> | undefined,
  namespace: string,
): CollisionResolution | undefined {
  // info 同 rawName 的已注册记录（裸名与命名空间化副本皆可能）
  const existingEntries = [...admitted.entries()].filter(([, e]) => e.rawName === candidate.name);
  if (existingEntries.length === 0) {
    return { name: candidate.name, dropped: [] };
  }

  const bareSkill = skillMap.get(candidate.name);
  const candidateInstalled = candidate._source?.provider === SKILLSHARE_PROVIDER_ID;
  const bareInstalled = bareSkill?._source?.provider === SKILLSHARE_PROVIDER_ID;
  const candidateCustom = candidate._source?.provider === CUSTOM_DIR_PROVIDER_ID;
  const bareCustom = bareSkill?._source?.provider === CUSTOM_DIR_PROVIDER_ID;
  // info 与候选正文 + frontmatter 完全一致的注册副本（identical 合并对象）
  const identical = existingEntries
    .filter(([key, e]) => e.body === candidateBody && deepEquals(e.frontmatter, candidateFrontmatter))
    .map(([key]) => key);

  if (bareSkill && ((bareInstalled && !candidateInstalled) || (candidateCustom && !bareCustom))) {
    if (identical.includes(candidate.name)) return { name: candidate.name, dropped: identical };
    const bareEntry = admitted.get(candidate.name);
    if (!bareEntry) return { name: candidate.name, dropped: identical };
    let namespacedBare = `${bareEntry.namespace}/${bareEntry.rawName}`;
    for (let n = 2; skillMap.has(namespacedBare) && !identical.includes(namespacedBare); n++) {
      namespacedBare = `${bareEntry.namespace}/${bareEntry.rawName}~${n}`;
    }
    return {
      name: candidate.name,
      dropped: identical,
      displaced: {
        newName: namespacedBare,
        warning: `name collision: ${bareInstalled ? 'installed ' : ''}"${bareEntry.rawName}" from ${bareSkill.filePath} is overridden by ${candidate.filePath}; available as "${namespacedBare}"`,
      },
    };
  }
  if (identical.length > 0) return undefined;

  // info 先到者保留裸名：仅候选命名空间化，占位时 ~N 递增
  let namespaced = `${namespace}/${candidate.name}`;
  for (let n = 2; skillMap.has(namespaced); n++) {
    namespaced = `${namespace}/${candidate.name}~${n}`;
  }
  if (bareSkill && !bareInstalled && candidateInstalled) {
    return {
      name: namespaced,
      dropped: [],
      warning: `name collision: installed "${candidate.name}" from ${candidate.filePath} is overridden by ${bareSkill.filePath}; available as "${namespaced}"`,
    };
  }
  const referencePath = existingEntries[0]?.[1].filePath ?? candidate.filePath;
  return {
    name: namespaced,
    dropped: [],
    warning: `name collision: "${candidate.name}" from ${candidate.filePath} differs from ${referencePath}; available as "${namespaced}"`,
  };
}
