/**
 * 计划批准（标题归一化 + 计划文件定位）
 *
 * 口径：
 * - 计划标题归一化为安全文件名（空格转连字符，非法字符丢弃），**永不重命名计划文件**；
 * - 批准时按「标题派生 slug → 扫描到的最新计划 → 状态记录路径」顺序定位计划文件；
 * - 定位失败时抛出可读错误，指引调用方先写计划文件再请求批准。
 */

/** 归一化后的计划标题 */
export interface NormalizedPlanTitle {
  /** 归一化标题 */
  title: string;
  /** 文件名（`<title>.md`） */
  fileName: string;
}

/**
 * 归一化计划标题
 *
 * @param title 原始标题
 * @returns 标题与文件名
 * @throws 标题为空 / 含路径分隔符 / 归一化后为空
 */
export function normalizePlanTitle(title: string): NormalizedPlanTitle {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error('计划标题不能为空。');
  }
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    throw new Error('计划标题不能包含路径分隔符或 ".."。');
  }
  const withoutExt = trimmed.replace(/\.md$/i, '');
  const sanitized = withoutExt
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!sanitized) {
    throw new Error('计划标题归一化后至少需要保留一个字母、数字、下划线或连字符。');
  }
  return { title: sanitized, fileName: `${sanitized}.md` };
}

/** 计划标题来源 */
export type PlanTitleSource = 'supplied' | 'heading' | 'filename' | 'default';

/** 计划标题解析结论 */
export interface ResolvedPlanTitle extends NormalizedPlanTitle {
  /** 标题来源 */
  source: PlanTitleSource;
}

/** 取首个一级标题 */
function firstLevelOneHeading(content: string): string {
  const match = content.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
  return match?.[1]?.trim() ?? '';
}

/** 取路径的文件名主干 */
function planFilenameStem(planFilePath: string): string {
  const withoutScheme = planFilePath.replace(/^[a-z][a-z0-9+.-]*:\/+/i, '');
  const lastSegment = withoutScheme.split(/[\\/]/).pop() ?? '';
  return lastSegment.replace(/\.md$/i, '');
}

/**
 * 解析计划标题（多候选依次尝试）
 *
 * 候选顺序：显式标题 → 正文首个一级标题 → 路径文件名主干 → 字面 `plan`。
 *
 * @param input 解析输入
 * @returns 归一化标题与来源
 */
export function resolvePlanTitle(input: {
  suppliedTitle?: unknown;
  planContent: string;
  planFilePath: string;
}): ResolvedPlanTitle {
  const candidates: Array<{ value: string; source: PlanTitleSource }> = [];
  if (typeof input.suppliedTitle === 'string' && input.suppliedTitle.trim()) {
    candidates.push({ value: input.suppliedTitle.trim(), source: 'supplied' });
  }
  const heading = firstLevelOneHeading(input.planContent);
  if (heading) {
    candidates.push({ value: heading, source: 'heading' });
  }
  const stem = planFilenameStem(input.planFilePath);
  if (stem) {
    candidates.push({ value: stem, source: 'filename' });
  }
  candidates.push({ value: 'plan', source: 'default' });

  for (const candidate of candidates) {
    try {
      const normalized = normalizePlanTitle(candidate.value);
      return { ...normalized, source: candidate.source };
    } catch {
      // info 候选不合法：继续下一个
    }
  }
  return { title: 'plan', fileName: 'plan.md', source: 'default' };
}

/**
 * 人性化标题（用于会话展示）
 *
 * @param title 归一化标题
 * @returns 首字母大写、连字符转空格的标题
 */
export function humanizePlanTitle(title: string): string {
  const spaced = title.replace(/[-_]+/g, ' ').trim();
  if (!spaced) {
    return '';
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * slug 对应的计划文件 URL
 *
 * @param slug 标题 slug
 * @returns `local://<slug>-plan.md`
 */
export function planFileUrlForSlug(slug: string): string {
  return `local://${slug}-plan.md`;
}

/** 批准后的计划 */
export interface ResolvedApprovedPlan {
  /** 计划文件路径 */
  planFilePath: string;
  /** 计划正文 */
  planContent: string;
  /** 归一化标题 */
  title: string;
}

/** 批准解析输入 */
export interface ResolveApprovedPlanInput {
  /** 代理提交的标题 */
  suppliedTitle?: unknown;
  /** 状态中记录的计划路径 */
  statePlanFilePath: string;
  /** 读取计划文件；不存在返回 null */
  readPlan: (planUrl: string) => Promise<string | null>;
  /** 列出候选计划文件（新→旧） */
  listPlanFiles?: () => Promise<string[]>;
}

/** 由显式标题派生 slug */
function planSlugFromSupplied(suppliedTitle: unknown): string | undefined {
  if (typeof suppliedTitle !== 'string' || !suppliedTitle.trim()) {
    return undefined;
  }
  try {
    const { title } = normalizePlanTitle(suppliedTitle);
    const slug = title.replace(/-plan$/i, '');
    return slug || title;
  } catch {
    return undefined;
  }
}

/**
 * 定位并定稿批准的计划（不重命名任何文件）
 *
 * @param input 解析输入
 * @returns 计划路径 / 正文 / 标题
 * @throws 全部候选都不存在
 */
export async function resolveApprovedPlan(
  input: ResolveApprovedPlanInput,
): Promise<ResolvedApprovedPlan> {
  const ordered: string[] = [];
  /** 去重追加候选 */
  const consider = (url: string | undefined): void => {
    if (url && !ordered.includes(url)) {
      ordered.push(url);
    }
  };

  const slug = planSlugFromSupplied(input.suppliedTitle);
  consider(slug ? planFileUrlForSlug(slug) : undefined);

  const listed = input.listPlanFiles ? await input.listPlanFiles() : [];
  consider(input.statePlanFilePath);
  for (const url of listed) {
    consider(url);
  }
  consider(input.statePlanFilePath);

  for (const url of ordered) {
    const content = await input.readPlan(url);
    if (content !== null) {
      const resolved = resolvePlanTitle({
        suppliedTitle: input.suppliedTitle,
        planContent: content,
        planFilePath: url,
      });
      return { planFilePath: url, planContent: content, title: resolved.title };
    }
  }

  const target = ordered[0] ?? input.statePlanFilePath;
  throw new Error(`未找到计划文件 ${target}。请求批准前请先把定稿计划写入该路径。`);
}
