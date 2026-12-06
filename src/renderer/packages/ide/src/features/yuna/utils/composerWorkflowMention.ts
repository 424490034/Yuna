/**
 * composerWorkflowMention — `#` 触发的工作流菜单纯逻辑（渲染层，无 IO）。
 *
 * 口径（承接设计 D7 / 归档激活层）：
 *   - `#` 只在词首触发（避免 `C#`、`issue#12` 之类误触发），与 `@` 提及互不干扰
 *   - 菜单项来自已初始化工作流（未初始化不出现在菜单）
 *   - 选中后插入 `@workflow:<id>` chip 标记，与会话激活语义一一对应
 */

/** `#` 查询范围（光标所在的 `#` 片段） */
export interface HashMentionRange {
  /** `#` 起始下标 */
  start: number;
  /** `#` 后查询词 */
  query: string;
}

/** 工作流菜单候选项（来自 workspace:listWorkflows 的 activatable） */
export interface WorkflowMenuSource {
  /** 工作流 id */
  id: string;
  /** 展示名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 触发词 */
  trigger: string;
  /** 阶段列表 */
  phases: readonly string[];
}

/** 工作流菜单项 */
export interface WorkflowMenuItem {
  /** 菜单项 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 副标题（阶段串联） */
  subtitle: string;
  /** 插入文本（chip 标记） */
  insertText: string;
}

/** 工作流 chip 标记前缀 */
export const WORKFLOW_CHIP_PREFIX = '@workflow:';

/**
 * 识别光标所在的 `#` 查询片段
 *
 * 触发条件：光标前最近的 `#` 之前必须是行首或空白（词首），
 * 且 `#` 与光标之间无空白与其他 `#`。
 *
 * @param value 输入框全文
 * @param caret 光标位置
 * @returns 范围；不在 `#` 片段内时 null
 */
export function getHashMentionRange(value: string, caret: number): HashMentionRange | null {
  if (caret <= 0) {
    return null;
  }
  const slice = value.slice(0, caret);
  // info 全角 ＃ 与 ASCII # 同等对待（中文输入法常见形态）
  const match = slice.match(/(?:#|\uFF03)([^\s#\uFF03]*)$/);
  if (!match || match.index === undefined) {
    return null;
  }
  // info 词首约束：`#` 前一字符必须是行首或空白
  const prevChar = match.index === 0 ? '' : slice[match.index - 1];
  if (prevChar && !/\s/.test(prevChar)) {
    return null;
  }
  return { start: match.index, query: match[1] ?? '' };
}

/**
 * 构建工作流菜单项
 *
 * @param workflows 已初始化工作流
 * @param query 查询词（按名称/触发词/描述模糊匹配）
 * @returns 菜单项
 */
export function buildWorkflowMenuItems(
  workflows: readonly WorkflowMenuSource[],
  query: string,
): WorkflowMenuItem[] {
  const normalized = query.trim().toLowerCase();
  const matched = normalized
    ? workflows.filter((workflow) =>
        `${workflow.name} ${workflow.trigger} ${workflow.description ?? ''}`
          .toLowerCase()
          .includes(normalized),
      )
    : [...workflows];
  return matched.map((workflow) => ({
    id: workflow.id,
    label: workflow.name,
    subtitle: workflow.phases.join(' → '),
    insertText: `${WORKFLOW_CHIP_PREFIX}${workflow.id}`,
  }));
}

/**
 * 判定插入文本是否为工作流 chip 标记
 *
 * @param text 插入文本
 * @returns 是否工作流标记
 */
export function isWorkflowMentionInsertText(text: string): boolean {
  return text.startsWith(WORKFLOW_CHIP_PREFIX);
}

/**
 * 从 chip 标记解出工作流 id
 *
 * @param text chip 标记
 * @returns 工作流 id；非工作流标记时 null
 */
export function parseWorkflowMentionId(text: string): string | null {
  if (!isWorkflowMentionInsertText(text)) {
    return null;
  }
  const id = text.slice(WORKFLOW_CHIP_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

/**
 * 把 `#` 片段替换为工作流 chip 标记（保留光标后正文）
 *
 * @param params 替换入参
 * @returns 新文本与光标位置
 */
export function applyWorkflowMention(params: {
  /** 输入框全文 */
  value: string;
  /** 光标位置 */
  caret: number;
  /** `#` 片段范围 */
  range: HashMentionRange;
  /** 工作流 id */
  workflowId: string;
}): { value: string; caret: number } {
  const token = `${WORKFLOW_CHIP_PREFIX}${params.workflowId}`;
  const before = params.value.slice(0, params.range.start);
  const after = params.value.slice(params.caret);
  // info chip 后保留一个空格，便于继续输入正文
  const inserted = `${token} `;
  return { value: `${before}${inserted}${after}`, caret: before.length + inserted.length };
}

/**
 * 从消息文本中解析所有工作流 chip（用于发送期激活）
 *
 * @param text 消息全文
 * @returns 工作流 id 列表（按出现顺序，去重）
 */
export function parseWorkflowMentions(text: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/@workflow:([a-z0-9][a-z0-9_-]*)/g)) {
    const id = match[1];
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/**
 * 剥离消息中的工作流 chip 标记（保留下游纯正文）
 *
 * @param text 消息全文
 * @returns 剥离标记后的正文
 */
export function stripWorkflowMentions(text: string): string {
  return text
    .replace(/@workflow:[a-z0-9][a-z0-9_-]*/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
