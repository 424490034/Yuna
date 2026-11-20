/**
 * planApprovalCore — 计划批准记录与执行参考门禁纯核心（无 IO）。
 *
 * 口径：只有用户显式批准过的计划路径才允许进入执行参考注入。批准记录按追加式
 * 保存，恢复时反向重放：遇到 plan / plan_paused 模式记录即停止（重新进入计划模式
 * 或暂停计划后，旧批准不再生效）。路径键归一与渲染层执行标记同形态。
 */

/** 计划模式记录类型 */
export type PlanApprovalMode =
  /** 进入计划模式（旧批准失效边界） */
  | 'plan'
  /** 计划模式暂停（旧批准失效边界） */
  | 'plan_paused'
  /** 非计划模式（可携带批准路径） */
  | 'none';

/** 单条计划模式/批准记录 */
export interface PlanApprovalRecord {
  /** 模式类型 */
  mode: PlanApprovalMode;
  /** 已批准计划文件路径（mode=none 时有效） */
  approvedPlanFilePath?: string;
  /** 已批准计划标题（无落盘路径时的匹配依据） */
  approvedPlanTitle?: string;
}

/** 解析出的已批准计划参考 */
export interface ApprovedPlanReference {
  /** 已批准计划文件路径（无路径批准时为 null） */
  path: string | null;
  /** 已批准计划标题（缺省 null） */
  title: string | null;
}

/** 每线程批准记录容量上限（防长会话无界增长） */
export const PLAN_APPROVAL_MAX_RECORDS = 64;

/** 判定是否为普通对象 */
function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 计划路径键归一：裁剪空白、统一正斜杠、转小写（与渲染层执行标记同口径）。
 * @param value 原始路径
 * @returns 归一键；空路径返回 null
 */
export function planApprovalPathKey(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().replace(/\\/g, '/').toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * 归一单条记录：非法模式丢弃；空路径/空标题视为未携带。
 * @param raw 原始记录
 * @returns 归一记录；非法时 null
 */
function normalizePlanApprovalRecord(raw: unknown): PlanApprovalRecord | null {
  if (!isRecordLike(raw)) {
    return null;
  }
  const mode = raw.mode;
  if (mode !== 'plan' && mode !== 'plan_paused' && mode !== 'none') {
    return null;
  }
  const path = typeof raw.approvedPlanFilePath === 'string'
    ? raw.approvedPlanFilePath.trim()
    : '';
  const title = typeof raw.approvedPlanTitle === 'string'
    ? raw.approvedPlanTitle.trim()
    : '';
  return {
    mode,
    ...(path ? { approvedPlanFilePath: path } : {}),
    ...(title ? { approvedPlanTitle: title } : {}),
  };
}

/**
 * 归一记录数组（读盘容错：丢弃非法项与非法模式）。
 * @param raw 原始值
 * @returns 归一记录数组
 */
export function normalizePlanApprovalRecords(raw: unknown): PlanApprovalRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: PlanApprovalRecord[] = [];
  for (const item of raw) {
    const record = normalizePlanApprovalRecord(item);
    if (record) {
      out.push(record);
    }
  }
  return out;
}

/** 判定两条记录是否等价（模式 + 路径键 + 标题） */
function isSamePlanApprovalRecord(
  left: PlanApprovalRecord,
  right: PlanApprovalRecord,
): boolean {
  return (
    left.mode === right.mode &&
    planApprovalPathKey(left.approvedPlanFilePath) ===
      planApprovalPathKey(right.approvedPlanFilePath) &&
    (left.approvedPlanTitle ?? '') === (right.approvedPlanTitle ?? '')
  );
}

/**
 * 追加一条记录：与末条等价时原样返回；超出容量上限保留最新记录。
 * @param records 既有记录（按时间正序）
 * @param record 待追加记录
 * @returns 新记录数组
 */
export function appendPlanApprovalRecord(
  records: readonly PlanApprovalRecord[],
  record: PlanApprovalRecord,
): PlanApprovalRecord[] {
  const normalized = normalizePlanApprovalRecord(record);
  if (!normalized) {
    return records as PlanApprovalRecord[];
  }
  const last = records[records.length - 1];
  if (last && isSamePlanApprovalRecord(last, normalized)) {
    return records as PlanApprovalRecord[];
  }
  const next = [...records, normalized];
  return next.length > PLAN_APPROVAL_MAX_RECORDS
    ? next.slice(next.length - PLAN_APPROVAL_MAX_RECORDS)
    : next;
}

/**
 * 反向重放批准记录：跳过普通记录，遇 plan / plan_paused 即停（旧批准失效）；
 * 最近一条携带路径或标题的批准记录生效。
 * @param records 批准记录（按时间正序）
 * @returns 已批准计划参考；无有效批准时 null
 */
export function resolveApprovedPlanReference(
  records: readonly PlanApprovalRecord[],
): ApprovedPlanReference | null {
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record.mode === 'plan' || record.mode === 'plan_paused') {
      return null;
    }
    const path = typeof record.approvedPlanFilePath === 'string'
      ? record.approvedPlanFilePath.trim()
      : '';
    const title = typeof record.approvedPlanTitle === 'string'
      ? record.approvedPlanTitle.trim()
      : '';
    if (path || title) {
      return {
        path: path || null,
        title: title || null,
      };
    }
  }
  return null;
}

/**
 * 判定执行载荷是否命中已批准参考：路径优先（归一后全等）；
 * 路径绑定的批准不放行无路径载荷；无路径批准按标题精确匹配。
 * @param reference 已批准计划参考
 * @param input 待执行计划载荷（路径/标题）
 * @returns 是否允许注入执行参考
 */
export function isPlanApprovedForExecution(
  reference: ApprovedPlanReference | null,
  input: { path?: unknown; title?: unknown },
): boolean {
  if (!reference) {
    return false;
  }
  const inputPathKey = planApprovalPathKey(input.path);
  if (inputPathKey) {
    return (
      reference.path !== null &&
      planApprovalPathKey(reference.path) === inputPathKey
    );
  }
  // info 路径绑定的批准不授权无路径载荷（防拿旧批准放行内联草稿）
  if (reference.path !== null) {
    return false;
  }
  const inputTitle = typeof input.title === 'string' ? input.title.trim() : '';
  return inputTitle.length > 0 && reference.title === inputTitle;
}
