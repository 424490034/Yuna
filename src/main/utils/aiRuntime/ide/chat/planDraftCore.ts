/**
 * planDraftCore — Plan 模式工具纯核心（洋葱圈 Core 层）
 * 完整实现 Plan 模式工具规格（ask_plan_question / plan_submit_draft）：
 * - 3+1 选项归一化校验（3 具体推荐 + 1 custom「其他（请填写）」）
 * - 结构化计划草稿归一化（title/goal/≥1 step/≥1 todo 强校验）
 * 纯函数无 IO；等待与回调由 Service/Rpc 层完成。
 */

/** 计划提问载荷（与渲染层 plan_question_request.question 对齐） */
export type PlanQuestionPayload = {
  text: string;
  options: { id: string; label: string }[];
  freeform?: boolean;
};

/** custom 选项识别正则（匹配 /other|其他|自定义|custom/） */
const CUSTOM_OPTION_RE = /^(other|其他|自定义|custom)/i;

/** custom 选项固定 label */
const CUSTOM_OPTION_LABEL = '其他（请填写）';

/**
 * 归一化计划提问参数（3+1 选项协议）
 * 非自由输入时：识别并去重已有 custom 项 → 不足 3 个具体选项报错 → 确保恰好 1 个 custom 收尾
 * @returns 归一化载荷；校验失败返回 null（工具侧转 isError）
 */
export function normalizePlanQuestionArgs(args: {
  question: string;
  options?: Array<string | { id?: string; label: string }>;
  freeform?: boolean;
}): PlanQuestionPayload | null {
  const text = String(args.question ?? '').trim();
  if (!text) {
    return null;
  }
  if (args.freeform === true) {
    // info freeform 分支（对齐 Async planQuestionTool）：取模型自带 options 首项作 custom label（字符串或 {label}），缺失才回退默认
    const firstOption = Array.isArray(args.options) ? args.options[0] : undefined;
    const label =
      (typeof firstOption === 'string'
        ? firstOption.trim()
        : firstOption && typeof firstOption === 'object'
          ? String(firstOption.label ?? '').trim()
          : '') || CUSTOM_OPTION_LABEL;
    return {
      text,
      options: [{ id: 'custom', label }],
      freeform: true,
    };
  }
  // info 非 freeform 缺 options 判无效（execute 回错误文本；schema 可空后防 map 崩溃）
  if (!Array.isArray(args.options)) {
    return null;
  }
  const normalized = args.options.map((o, i) => {
    if (typeof o === 'string') {
      return { id: `opt-${i + 1}`, label: o };
    }
    return { id: o.id ?? `opt-${i + 1}`, label: o.label };
  });
  // info 拆分具体选项与 custom 项
  const concrete = normalized.filter((o) => !CUSTOM_OPTION_RE.test(o.label));
  const custom = normalized.filter((o) => CUSTOM_OPTION_RE.test(o.label));
  // info 具体选项 >3 时截取前 3（对齐 Async 容忍超量不报错；<3 才判无效）
  const pickedConcrete = concrete.slice(0, 3);
  if (pickedConcrete.length < 3) {
    return null;
  }
  const concreteIds = new Set(pickedConcrete.map((o) => o.id));
  if (concreteIds.size !== pickedConcrete.length) {
    return null;
  }
  return {
    text,
    options: [
      ...pickedConcrete,
      { id: 'custom', label: custom[0]?.label ?? CUSTOM_OPTION_LABEL },
    ],
  };
}

/** 计划草稿文件变更项 */
export type PlanDraftFileChange = {
  path: string;
  action: 'Edit' | 'New' | 'Delete';
  description?: string;
};

/** 结构化计划草稿（与渲染层 planDraft.ts PlanDraftSubmission 契约对齐；steps description 必填对齐 Async 硬校验） */
export type PlanDraftSubmission = {
  title: string;
  goal: string;
  implementationSteps: Array<{ title: string; description: string }>;
  todos: Array<{ id?: string; content: string; status?: 'pending' | 'completed' }>;
  scopeContext?: string[];
  executionOverview?: string[];
  filesToChange?: PlanDraftFileChange[];
  risksAndEdgeCases?: string[];
  openQuestions?: string[];
};

/** 宽松字符串数组归一（过滤非字符串与空串） */
const looseStringArray = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const out = value
    .map((v) => String(v ?? '').trim())
    .filter((v) => v.length > 0);
  return out.length > 0 ? out : undefined;
};

/**
 * 归一化计划草稿（强校验：title/goal/≥1 step/≥1 todo；对齐渲染层 normalizePlanDraftSubmission）
 * @returns 归一化草稿；校验失败返回 null
 */
export function normalizePlanDraft(args: Record<string, unknown>): PlanDraftSubmission | null {
  const title = String(args.title ?? '').trim();
  const goal = String(args.goal ?? '').trim();
  if (!title || !goal) {
    return null;
  }
  const rawSteps = Array.isArray(args.implementationSteps) ? args.implementationSteps : [];
  const steps = rawSteps
    .map((s) => {
      if (typeof s === 'string') {
        // info 纯字符串 step：title 即全文，description 补同文（渲染层要求非空，缺省会整条丢弃）
        const text = s.trim();
        return text ? { title: text, description: text } : null;
      }
      const record = s as { title?: unknown; description?: unknown };
      const stepTitle = String(record.title ?? '').trim();
      const description = String(record.description ?? '').trim();
      // info description 必填（对齐 Async normalizePlanDraftSubmission 硬校验：title+description 均非空），
      // 否则主进程放行、渲染层整条丢弃的契约裂缝会让草稿面板解析失败
      if (!stepTitle || !description) {
        return null;
      }
      return { title: stepTitle, description };
    })
    .filter((s): s is { title: string; description: string } => s !== null);
  const rawTodos = Array.isArray(args.todos) ? args.todos : [];
  const todos = rawTodos
    .map((t) => {
      if (typeof t === 'string') {
        return { content: t.trim() };
      }
      const record = t as { id?: unknown; content?: unknown; status?: unknown };
      const content = String(record.content ?? '').trim();
      if (!content) {
        return null;
      }
      const status = record.status === 'completed' ? 'completed' as const : 'pending' as const;
      const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : undefined;
      return {
        ...(id ? { id } : {}),
        content,
        status,
      };
    })
    .filter((t): t is { id?: string; content: string; status: 'pending' | 'completed' } => t !== null)
    // info 模型漏带 id 时自动补齐（渲染层按 id 渲染勾选状态，缺 id 会破坏交互）
    .map((t, i) => ({ id: t.id ?? `todo-${i + 1}`, content: t.content, status: t.status }));
  if (steps.length === 0 || todos.length === 0) {
    return null;
  }
  const filesToChange = Array.isArray(args.filesToChange)
    ? args.filesToChange
        .map((f) => {
          const record = f as { path?: unknown; action?: unknown; description?: unknown };
          const filePath = String(record.path ?? '').trim();
          // info action 缺省 Edit（模型漏带动作时按编辑处理，防整条记录被拒导致计划文件清单残缺）
          const rawAction = String(record.action ?? '').trim();
          const action = rawAction || 'Edit';
          if (!filePath || !['Edit', 'New', 'Delete'].includes(action)) {
            return null;
          }
          const description = String(record.description ?? '').trim();
          return {
            path: filePath,
            action: action as 'Edit' | 'New' | 'Delete',
            ...(description ? { description } : {}),
          };
        })
        .filter((f): f is PlanDraftFileChange => f !== null)
    : undefined;
  return {
    title,
    goal,
    implementationSteps: steps,
    todos,
    ...(looseStringArray(args.scopeContext) ? { scopeContext: looseStringArray(args.scopeContext) } : {}),
    ...(looseStringArray(args.executionOverview)
      ? { executionOverview: looseStringArray(args.executionOverview) }
      : {}),
    ...(filesToChange && filesToChange.length > 0 ? { filesToChange } : {}),
    ...(looseStringArray(args.risksAndEdgeCases)
      ? { risksAndEdgeCases: looseStringArray(args.risksAndEdgeCases) }
      : {}),
    ...(looseStringArray(args.openQuestions)
      ? { openQuestions: looseStringArray(args.openQuestions) }
      : {}),
  };
}

/** 计划草稿提交载荷（渲染层从 assistant 消息解析的形状） */
export type PlanDraftToolCall = {
  toolName: 'plan_submit_draft';
  args: PlanDraftSubmission;
};

/** 渲染层可解析的 tool_call 标记序列化（对齐 agentChatSegments 消费契约） */
export function renderPlanDraftToolCall(draft: PlanDraftSubmission): string {
  return `\n<tool_call tool="plan_submit_draft">${JSON.stringify(draft)}</tool_call>\n`;
}
