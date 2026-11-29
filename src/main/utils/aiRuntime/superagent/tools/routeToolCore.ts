// info Main Session 路由工具的内核：逐项字段校验 + 同批次依赖感知（纯函数，无 I/O）
// info 关键取舍：schema 只描述形状，各 kind 需要的字段在运行时逐项校验，
// info 因此「缺一个字段」或「某字段越界」的项只被单独拒绝，不影响同批其余项

/** 路由决定类型 */
export type RouteKind = 'accept' | 'attach' | 'ignore' | 'stop';

/** 除 kind / trigger_id 之外的可选字段 */
export type RouteField = 'ticket_id' | 'title' | 'worktree_name' | 'acknowledgement' | 'note' | 'reason';

/** 单条路由决定 */
export interface RouteItem {
  /** 决定类型 */
  kind: RouteKind;
  /** 候选卡片上的 trigger_id（决定它即决定其整批） */
  trigger_id: string;
  /** attach / stop：目标工单 */
  ticket_id?: string | null;
  /** accept：工单标题 */
  title?: string | null;
  /** accept：工作目录名 */
  worktree_name?: string | null;
  /** accept：确认语 */
  acknowledgement?: string | null;
  /** accept / attach：路由备注（可选） */
  note?: string | null;
  /** ignore / stop：理由（ignore 必填，stop 可选） */
  reason?: string | null;
}

/** 字段校验器：返回错误描述，通过返回 undefined */
export type FieldCheck = (value: string) => string | undefined;

/** 单个字段的校验与读写关系 */
export interface RouteFieldSpec {
  /** 值校验 */
  check: FieldCheck;
  /** 该 kind 会读取此字段（提供即校验） */
  reads: readonly RouteKind[];
  /** 该 kind 必须提供此字段 */
  needs: readonly RouteKind[];
}

/** 非空校验 */
const nonEmpty: FieldCheck = (value) => (value.trim() === '' ? 'must not be blank' : undefined);

/** 长度上限校验 */
const maxLength =
  (limit: number): FieldCheck =>
  (value) =>
    value.length > limit ? `must not exceed ${limit} characters` : undefined;

/** 工作目录名：1~4 个小写英文词 */
const worktreeName: FieldCheck = (value) =>
  /^[a-z]+(?:-[a-z0-9]+){0,3}$/.test(value)
    ? undefined
    : 'Use 1-4 short English words in lowercase kebab-case, at most 32 characters';

/** 字段规格表（reads 与 needs 分开，才能表达「读取但可空」） */
export const ROUTE_FIELDS: Readonly<Record<RouteField, RouteFieldSpec>> = {
  ticket_id: { check: nonEmpty, reads: ['attach', 'stop'], needs: ['attach', 'stop'] },
  title: { check: maxLength(200), reads: ['accept'], needs: ['accept'] },
  worktree_name: { check: worktreeName, reads: ['accept'], needs: ['accept'] },
  acknowledgement: { check: maxLength(200), reads: ['accept'], needs: ['accept'] },
  note: { check: maxLength(400), reads: ['accept', 'attach'], needs: [] },
  reason: { check: maxLength(500), reads: ['ignore', 'stop'], needs: ['ignore'] },
};

/** 字段遍历顺序（固定，便于错误信息稳定） */
const FIELD_ORDER: readonly RouteField[] = [
  'ticket_id',
  'title',
  'worktree_name',
  'acknowledgement',
  'note',
  'reason',
];

/**
 * 判断一条路由决定为何不能执行。
 * @param item 决定
 * @returns 错误描述；可执行返回 undefined
 */
export function invalidRouteItem(item: RouteItem): string | undefined {
  for (const field of FIELD_ORDER) {
    const spec = ROUTE_FIELDS[field];
    // info 该 kind 不读此字段 → 跳过（即使传了也不校验，避免误拒）
    if (!spec.reads.includes(item.kind)) {
      continue;
    }
    const value = item[field];
    if (value === undefined || value === null || value.trim() === '') {
      if (spec.needs.includes(item.kind)) {
        return `${item.kind} needs ${field}`;
      }
      continue;
    }
    const problem = spec.check(value);
    if (problem) {
      return `${field}: ${problem}`;
    }
  }
  return undefined;
}

/**
 * 判断一条决定是否与本次调用中更早的决定冲突。
 * info 一个 Eval 的决定覆盖整批：前面的项已决定某 Trigger（连带其批次）后，后面不能单独 ignore 它
 * @param item 决定
 * @param decided 本次调用中已决定的 Trigger → 决定它的 Trigger id
 * @returns 冲突描述；无冲突返回 undefined
 */
export function batchConflict(item: RouteItem, decided: ReadonlyMap<string, string>): string | undefined {
  const earlier = decided.get(item.trigger_id);
  if (earlier && item.kind === 'ignore') {
    return `Decided in this call with ${earlier}, whose Decision took its batch`;
  }
  return undefined;
}

/** 非 exec 类工具名（结构性断言用：Main 工具集永不含执行类工具） */
export const EXECUTION_TOOL_NAMES = [
  'run_command',
  'read_file',
  'write_file',
  'edit_file',
  'apply_patch',
  'list_dir',
  'grep',
  'glob',
  'web_fetch',
  'browser',
] as const;

/**
 * 断言一组工具名不含任何执行类工具。
 * @param names 工具名列表
 * @returns 命中的执行类工具名（空数组表示通过）
 */
export function executionToolsFound(names: readonly string[]): string[] {
  const forbidden = new Set<string>(EXECUTION_TOOL_NAMES);
  return names.filter((name) => forbidden.has(name));
}
