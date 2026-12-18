/**
 * cordisInteractionBridge — 把 IDE 交互门桥接为 cordis 服务应答器。
 *
 * 职责：
 *   1. 审批：`ctx.approval` 的 ask 请求 → IDE 审批卡（等用户决策）
 *   2. 提问：`ctx.userQuestions` 的 ask 请求 → IDE ask 表单卡（等用户提交）
 *
 * 约束：
 *   - 事件推送函数由调用方注入，本模块不依赖聊天服务（避免循环引用）
 *   - 决策取消、超时、拒绝一律映射为拒绝，绝不因异常放行
 */
import { waitToolApprovalDetailed, waitUserInput } from '../../../chat/agentInteractionCore';
import type {
  InteractionApprovalRequest,
  InteractionUserInputRequest,
  ToolApprovalWaitOutcome,
} from '../../../chat/agentInteractionCore';
import { formatApprovalWaitLog } from '../../../chat/cuaMetricsLogCore';
import { aiLogger } from '../../../../../logger';
import { parseAskForm } from '../../../../../../../shared/ide/askForm/parse';
import {
  configureCordisApprovalResolver,
  type CordisApprovalOutcome,
  type CordisApprovalRequest,
  type CordisApprovalResolver,
} from './cordisApprovalService';
import {
  CordisUserQuestionError,
  configureCordisUserQuestionAnswerer,
  type CordisUserQuestionAnswer,
  type CordisUserQuestionAnswerer,
  type CordisUserQuestionItem,
  type CordisUserQuestionRequest,
} from './cordisUserQuestionService';
import {
  configureCordisSessionDirectoryResolver,
  resetCordisSessionDirectoryResolver,
} from './cordisWorkingDirectoryService';
import { configureDshAgentMessageDeliverer } from './dshSessionCompat';
import { deliverCordisAgentMessage } from '../cordisAgentMessaging';
import {
  syncCordisSessionPermission,
  type CordisShellPermissionMode,
} from './cordisPermissionSync';

/** 交互门来源（轮次身份与事件推送） */
export interface CordisInteractionSource {
  /** 线程 id */
  threadId: string;
  /** 轮次取消信号 */
  signal: AbortSignal;
  /** 会话工作区根（插件 ctx.workingDirectory 数据源） */
  workspaceRoot?: string | null;
  /** 子任务 id（审批卡/提问卡来源标注） */
  agentId?: string;
  /** 子任务标题 */
  agentTitle?: string;
  /** IDE 命令权限三档（同步到 dsh 会话沙箱/审批策略） */
  shellPermissionMode?: CordisShellPermissionMode;
  /** 事件推送到渲染层 */
  emit: (payload: Record<string, unknown>) => void;
  /** 审批决策超时窗口（毫秒；缺省读 YUNA_GATE_DECISION_TIMEOUT_MS，默认 30 分钟，0 关闭） */
  approvalTimeoutMs?: number;
}

/**
 * 解析 cordis 审批决策超时窗口（毫秒）
 *
 * @returns 超时毫秒数；0 表示关闭
 */
function resolveApprovalDecisionTimeoutMs(): number {
  const raw = process.env.YUNA_GATE_DECISION_TIMEOUT_MS;
  if (raw !== undefined) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 30 * 60 * 1000;
}

/**
 * 把宿主审批等待终态映射为官方四态审批结论
 *
 * @param outcome 宿主审批等待终态
 * @returns 官方四态审批结论
 */
export function mapToolApprovalWaitOutcome(
  outcome: ToolApprovalWaitOutcome,
): CordisApprovalOutcome {
  if (outcome === 'approved' || outcome === 'session-memory') {
    return 'allowed-once';
  }
  if (outcome === 'denied') {
    return 'rejected';
  }
  // info 超时与轮次取消语义一致：按取消结算，不伪装成用户显式拒绝
  return 'cancelled';
}

/**
 * 转义 HTML 文本（问题/选项内容进入表单结构）
 *
 * @param text 原始文本
 * @returns 转义后的文本
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 把单个提问渲染为表单区块
 *
 * @param question 提问条目
 * @returns HTML 片段
 */
function renderQuestion(question: CordisUserQuestionItem): string {
  const heading = escapeHtml(question.header || question.question);
  const body = question.header ? `<p>${escapeHtml(question.question)}</p>` : '';
  const detail = question.detail ? `<pre>${escapeHtml(question.detail)}</pre>` : '';
  const options = question.options ?? [];
  if (options.length === 0) {
    // info 无选项时退化为自由文本输入
    return [
      '<fieldset>',
      `<legend>${heading}</legend>`,
      body,
      detail,
      `<textarea name="${escapeHtml(question.id)}" rows="3" required></textarea>`,
      '</fieldset>',
    ].join('');
  }
  const type = question.multiSelect ? 'checkbox' : 'radio';
  const controls = options
    .map((option) => {
      const label = escapeHtml(option.label);
      const description = option.description ? `<small>${escapeHtml(option.description)}</small>` : '';
      return [
        '<label>',
        `<input type="${type}" name="${escapeHtml(question.id)}" value="${label}">`,
        `<span>${label}</span>`,
        description,
        '</label>',
      ].join('');
    })
    .join('');
  return ['<fieldset>', `<legend>${heading}</legend>`, body, detail, controls, '</fieldset>'].join('');
}

/**
 * 把提问列表渲染为 ask 表单 HTML
 *
 * @param questions 提问列表
 * @returns 表单 HTML
 */
export function renderQuestionsForm(questions: readonly CordisUserQuestionItem[]): string {
  return `<form>${questions.map(renderQuestion).join('')}</form>`;
}

/**
 * 把表单提交值还原为单题答案
 *
 * @param question 提问条目
 * @param raw 提交值
 * @returns 单题答案
 */
function toAnswerItem(
  question: CordisUserQuestionItem,
  raw: unknown,
): CordisUserQuestionAnswer['answers'][number] {
  const labels = (question.options ?? []).map((option) => option.label);
  const values = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string')
    : typeof raw === 'string' && raw.trim() !== ''
      ? [raw]
      : [];
  const selected = values.filter((value) => labels.includes(value));
  const custom = values.filter((value) => !labels.includes(value)).join('\n');
  return { id: question.id, selected, ...(custom ? { custom } : {}) };
}

/**
 * 创建审批应答器（IDE 审批卡）
 *
 * @param source 交互门来源
 * @returns 应答器
 */
export function createCordisApprovalResolver(
  source: CordisInteractionSource,
): CordisApprovalResolver {
  return async (request: CordisApprovalRequest) => {
    /** 已下发审批卡 id（等待落定后推送撤卡事件） */
    let approvalId: string | null = null;
    // info 复用既有审批门：会话记忆命中免弹卡、轮次取消自动拒绝、超时自动拒绝
    const waited = await waitToolApprovalDetailed({
      threadId: source.threadId,
      signal: request.signal ?? source.signal,
      emit: (req: InteractionApprovalRequest) => {
        approvalId = req.approvalId;
        source.emit({
          type: 'tool_approval_request',
          threadId: source.threadId,
          ...(source.agentId ? { agentId: source.agentId } : {}),
          ...(req as Record<string, unknown>),
          toolName: request.toolName,
        });
      },
      toolName: request.toolName,
      ...(request.reason ? { detail: request.reason } : {}),
      decisionTimeoutMs: source.approvalTimeoutMs ?? resolveApprovalDecisionTimeoutMs(),
    });
    const mappedOutcome = mapToolApprovalWaitOutcome(waited.outcome);
    aiLogger.info(
      formatApprovalWaitLog({
        threadId: source.threadId,
        toolName: request.toolName,
        ...(approvalId ? { approvalId } : {}),
        outcome: waited.outcome,
        waitedMs: waited.waitedMs,
        mappedOutcome,
        ...(source.agentId ? { agentId: source.agentId } : {}),
      }),
    );
    if (approvalId) {
      // info 审批门已落定（含取消/中止/其他窗口响应）：推送撤卡事件，避免渲染层残留失效审批卡
      source.emit({
        type: 'tool_approval_dismissed',
        threadId: source.threadId,
        approvalId,
      });
    }
    return mappedOutcome;
  };
}

/**
 * 创建提问应答器（IDE ask 表单卡）
 *
 * @param source 交互门来源
 * @returns 应答器
 */
export function createCordisUserQuestionAnswerer(
  source: CordisInteractionSource,
): CordisUserQuestionAnswerer {
  return async (request: CordisUserQuestionRequest): Promise<CordisUserQuestionAnswer> => {
    const html = renderQuestionsForm(request.questions);
    /** 已下发提问卡 id（等待落定后推送撤卡事件） */
    let requestId: string | null = null;
    const submission = await waitUserInput({
      threadId: source.threadId,
      signal: request.signal ?? source.signal,
      emit: (req: InteractionUserInputRequest) => {
        requestId = req.requestId;
        source.emit({
          type: 'user_input_request',
          threadId: source.threadId,
          request: req,
        });
      },
      html,
      form: parseAskForm(html),
      questions: request.questions,
      ...(source.agentId
        ? { agentId: source.agentId, agentTitle: source.agentTitle ?? source.agentId }
        : {}),
    });
    if (requestId) {
      // info 提问门已落定（含取消/中止/其他窗口响应）：推送撤卡事件，避免渲染层残留失效提问卡
      source.emit({
        type: 'user_input_dismissed',
        threadId: source.threadId,
        requestId,
      });
    }
    if (submission.aborted) {
      // info 与官方同口径：等待被中止按 ASK_ABORTED 抛错，不伪造空选择答案
      throw new CordisUserQuestionError(
        'ask_user_question was aborted before the user answered',
        'ASK_ABORTED',
      );
    }
    const answers = request.questions.map((question) =>
      toAnswerItem(question, submission.data[question.id]),
    );
    return { answers };
  };
}

/**
 * 在交互门作用域内运行任务（安装应答器，退出即复位）。
 *
 * 插件工具执行期才安装应答器：审批/提问卡片必须绑定到当前轮次的线程与窗口，
 * 统计其他时刻安装没有可用的交互上下文。
 *
 * @param source 交互门来源
 * @param task 待执行任务
 * @returns 任务结果
 */
export async function runWithCordisInteraction<T>(
  source: CordisInteractionSource,
  task: () => Promise<T>,
): Promise<T> {
  // info 交互门前同步命令权限：三档权限落实到会话沙箱与审批策略
  syncCordisSessionPermission({
    threadId: source.threadId,
    workspaceRoot: source.workspaceRoot,
    shellPermissionMode: source.shellPermissionMode,
  });
  configureCordisApprovalResolver(createCordisApprovalResolver(source));
  configureCordisUserQuestionAnswerer(createCordisUserQuestionAnswerer(source));
  // info 会话目录来源：插件 ctx.workingDirectory 读到当前会话工作区根
  configureCordisSessionDirectoryResolver(() => source.workspaceRoot ?? null);
  // info 编程发消息：插件 Agent.followup|steer|inject 落到本会话队列
  configureDshAgentMessageDeliverer((mode, text) =>
    deliverCordisAgentMessage({
      threadId: source.threadId,
      mode,
      text,
      source: source.agentId ?? 'plugin',
    }).delivered,
  );
  try {
    return await task();
  } finally {
    configureCordisApprovalResolver(null);
    configureCordisUserQuestionAnswerer(null);
    resetCordisSessionDirectoryResolver();
    configureDshAgentMessageDeliverer(null);
  }
}
