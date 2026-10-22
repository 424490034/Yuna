/**
 * 技能包校验与索引
 *
 * 口径：
 * - 技能清单必须有合法名称（仅字母数字与 `-`/`_`），版本可选但格式受限；
 * - 校验只报告问题，不修改原数据（调用方决定是否拒绝安装）；
 * - 建索引时同名技能给出冲突清单，不静默覆盖。
 */

/** 技能清单 */
export interface SkillManifest {
  /** 名称 */
  name: string;
  /** 版本（语义化简写：数字与点） */
  version?: string;
  /** 描述 */
  description?: string;
  /** 入口文件 */
  entry?: string;
  /** 附带文件 */
  files?: readonly string[];
}

/** 校验结论 */
export interface SkillManifestValidation {
  /** 是否通过 */
  ok: boolean;
  /** 错误 */
  errors: string[];
  /** 告警 */
  warnings: string[];
  /** 规范化清单（通过时有效） */
  manifest?: SkillManifest;
}

/** 技能名合法形态 */
const SKILL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 版本合法形态 */
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/;

/**
 * 校验技能清单
 *
 * @param raw 原始清单
 * @returns 校验结论
 */
export function validateSkillManifest(raw: unknown): SkillManifestValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['技能清单必须是对象'], warnings };
  }
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name) {
    errors.push('技能名不能为空');
  } else if (!SKILL_NAME_PATTERN.test(name)) {
    errors.push('技能名只能包含字母、数字、下划线与连字符（不超过 64 字符）');
  }

  const version = typeof record.version === 'string' ? record.version.trim() : undefined;
  if (version && !VERSION_PATTERN.test(version)) {
    warnings.push('版本号不是语义化格式，将按普通字符串处理');
  }

  const description = typeof record.description === 'string' ? record.description.trim() : undefined;
  if (!description) {
    warnings.push('缺少描述，检索时可见性会降低');
  }

  const entry = typeof record.entry === 'string' ? record.entry.trim() : undefined;
  if (entry && (entry.startsWith('/') || entry.includes('..'))) {
    errors.push('入口文件必须是包内相对路径');
  }

  const files = Array.isArray(record.files)
    ? record.files.filter((item): item is string => typeof item === 'string')
    : undefined;

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }
  return {
    ok: true,
    errors,
    warnings,
    manifest: {
      name,
      ...(version ? { version } : {}),
      ...(description ? { description } : {}),
      ...(entry ? { entry } : {}),
      ...(files ? { files } : {}),
    },
  };
}

/** 索引结论 */
export interface SkillPackageIndex {
  /** 名称 → 清单（保留首个） */
  byName: Map<string, SkillManifest>;
  /** 同名冲突（名称 → 全部清单） */
  conflicts: Array<{ name: string; manifests: SkillManifest[] }>;
}

/**
 * 构建技能包索引
 *
 * @param manifests 已校验清单
 * @returns 索引结论
 */
export function buildSkillPackageIndex(manifests: readonly SkillManifest[]): SkillPackageIndex {
  const byName = new Map<string, SkillManifest>();
  const grouped = new Map<string, SkillManifest[]>();
  for (const manifest of manifests) {
    const key = manifest.name.toLowerCase();
    const bucket = grouped.get(key) ?? [];
    bucket.push(manifest);
    grouped.set(key, bucket);
    if (!byName.has(key)) {
      byName.set(key, manifest);
    }
  }
  const conflicts: SkillPackageIndex['conflicts'] = [];
  for (const [name, bucket] of grouped) {
    if (bucket.length > 1) {
      conflicts.push({ name, manifests: bucket });
    }
  }
  return { byName, conflicts };
}
