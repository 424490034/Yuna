/**
 * 计划交接（读取计划正文交给子代理）
 *
 * 口径：
 * - 交接的是**计划正文**（不是摘要猜测），读取失败/为空视为无计划；
 * - 计划模式下不交接（探索期草稿不能被当作已批准计划）；
 * - 返回值保留原路径用于展示。
 */

/** 交接用的计划引用 */
export interface OverallPlanReference {
  /** 计划路径（展示用） */
  path: string;
  /** 计划正文 */
  content: string;
}

/** 计划交接入参 */
export interface LoadPlanReferenceInput {
  /** 计划路径 */
  planReferencePath: string;
  /** 读取实现；不存在返回 null */
  readPlan: (planPath: string) => Promise<string | null>;
  /** 是否处于计划模式（是则不交接） */
  planModeEnabled?: boolean;
}

/**
 * 加载当前计划用于交接
 *
 * @param input 交接入参
 * @returns 计划引用；无计划 / 计划模式 / 内容为空时返回 undefined
 */
export async function loadOverallPlanReference(
  input: LoadPlanReferenceInput,
): Promise<OverallPlanReference | undefined> {
  if (input.planModeEnabled === true) {
    return undefined;
  }
  if (!input.planReferencePath.trim()) {
    return undefined;
  }
  const content = await input.readPlan(input.planReferencePath);
  if (content === null || !content.trim()) {
    return undefined;
  }
  return { path: input.planReferencePath, content };
}

/**
 * 渲染交接提示（供编排层注入子代理上下文）
 *
 * @param reference 计划引用
 * @returns 交接文本
 */
export function renderPlanHandoff(reference: OverallPlanReference): string {
  return [
    `<plan-reference path="${reference.path}">`,
    '以下是当前计划正文，作为本次子任务的执行依据：',
    '',
    reference.content,
    '</plan-reference>',
  ].join('\n');
}
