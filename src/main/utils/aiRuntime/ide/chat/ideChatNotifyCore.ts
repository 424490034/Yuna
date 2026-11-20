/**
 * ideChatNotifyCore — 交互门事件系统通知。
 *
 * 拦截五类交互门事件（审批/提问/输入/决策），仅在目标窗口失焦或
 * 最小化时发送系统通知；点击通知聚焦窗口并经注册回调定位会话。
 * 点击定位回调由 chatRpc 注册（focusIdeThreadForWindow），避免
 * 本模块与 chatRpc 的循环依赖。
 */

import {
  isInteractionGateEvent,
  shouldNotifyForWindow,
  createNotificationDeduper,
  type WindowStateSample,
} from './notificationGateCore';
import { winNotification } from '../../../ElectronNotification';
import {
  getYunaWindowById,
  resolveYunaWindowHostId,
} from '../../../routerWin/ide/yunaAppWindow';
import { fieldQuestions } from '../../../../../shared/ide/askForm/data';
import type { HtmlForm } from '../../../../../shared/ide/askForm/types';
import { spansText } from '../../../../../shared/ide/askForm/spans';
import { readAskSettings } from './askSettings';

/** 通知点击回调（chatRpc 注册，完成焦点登记与渲染层定位） */
export type IdeChatNotifyClickHandler = (yunaWinId: string, threadId: string) => void;

/** 支持窗口状态探测的最小接口（BrowserWindow 天然满足，测试可传探针） */
export interface NotifyWindowStateHost {
  isFocused(): boolean;
  isMinimized(): boolean;
}

/** 提取后的交互门事件信息（record 为原始 payload 对象） */
export interface IdeGatePayloadInfo {
  /** 事件类型（五类交互门之一） */
  type: string;
  /** 所属线程 id */
  threadId: string;
  /** 原始 payload 对象（供文案提取） */
  record: Record<string, unknown>;
}

/** 同线程同门类型的通知去重窗口（毫秒） */
const GATE_NOTIFY_DEDUPE_WINDOW_MS = 15_000;

/** 门事件类型 → 兜底通知文案（payload 无可读字段时使用） */
const GATE_FALLBACK_BODY: Record<string, string> = {
  tool_approval_request: '工具执行等待你的审批',
  cfg_approval_request: '配置变更等待你的确认',
  user_input_request: 'AI 助手等待你的输入',
  plan_question_request: '计划提问等待你的回答',
  agent_mistake_limit: '连续工具失败达到阈值，等待你的决策',
};

/** 通知标题（统一文案） */
const GATE_NOTIFY_TITLE = 'AI 助手等待确认';

/** 模块级去重器（同线程同门类型窗口期内仅通知一次） */
let allowGateNotification = createNotificationDeduper(GATE_NOTIFY_DEDUPE_WINDOW_MS);

/** 已注册的点击回调（未注册时点击仅聚焦窗口） */
let clickHandler: IdeChatNotifyClickHandler | null = null;

/** 提取交互门事件关键字段（非对象/非门类型/缺 threadId 返回 null） */
export function extractGatePayload(payload: unknown): IdeGatePayloadInfo | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const type = record.type;
  const threadId = record.threadId;
  if (typeof type !== 'string' || !isInteractionGateEvent(type)) {
    return null;
  }
  if (typeof threadId !== 'string' || !threadId) {
    return null;
  }
  return { type, threadId, record };
}

/** 从门 payload 尽力提取人类可读细节文案（顶层字段优先，嵌套问题次之） */
function resolveGateBodyText(type: string, record: Record<string, unknown>): string {
  // info 顶层常见文案字段按优先级提取
  for (const key of ['detail', 'question', 'message', 'toolName', 'title']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  // info user_input_request 从解析后的 ask 表单提取首个命名字段的问题文本
  const request = record.request;
  if (request && typeof request === 'object') {
    const form = (request as { form?: HtmlForm }).form;
    if (form) {
      const questions = fieldQuestions(form);
      for (const field of form.fields) {
        if (!field.name) {
          continue;
        }
        const question = questions.get(field)?.trim();
        if (question) {
          return question;
        }
      }
      for (const section of form.sections) {
        for (const block of section.blocks) {
          if (block.kind === 'text') {
            const text = spansText(block.spans).trim();
            if (text) {
              return text;
            }
          }
        }
      }
    }
  }
  return GATE_FALLBACK_BODY[type] ?? 'AI 助手等待你的确认';
}

/** 注册通知点击回调（chatRpc 启动时调用，解耦循环依赖） */
export function registerIdeChatNotifyClickHandler(handler: IdeChatNotifyClickHandler): void {
  clickHandler = handler;
}

/** 点击通知后聚焦目标窗口（发起窗口优先，缺失回退宿主；最小化先还原） */
function focusWindowById(yunaWinId: string): void {
  try {
    const direct = getYunaWindowById(yunaWinId);
    const target =
      direct && !direct.isDestroyed()
        ? direct
        : getYunaWindowById(resolveYunaWindowHostId(yunaWinId) ?? yunaWinId);
    if (!target || target.isDestroyed()) {
      return;
    }
    if (target.isMinimized()) {
      target.restore();
    }
    target.show();
    target.focus();
  } catch {
    // info 窗口操作失败静默降级（定位回调仍会执行）
  }
}

/** 交互门事件通知入口：门判定 → 失焦判定 → 去重 → 发送系统通知 */
export function notifyInteractionGateIfNeeded(
  yunaWinId: string,
  payload: unknown,
  win: NotifyWindowStateHost,
): void {
  // info 仅五类交互门事件触发通知
  const gate = extractGatePayload(payload);
  if (!gate) {
    return;
  }
  // info ask 通知开关关闭时跳过（其余门类型不受影响）
  if (gate.type === 'user_input_request' && !readAskSettings().notifyEnabled) {
    return;
  }
  // info 窗口状态读取失败（已销毁）按无需通知处理
  let sample: WindowStateSample;
  try {
    sample = { isFocused: win.isFocused(), isMinimized: win.isMinimized() };
  } catch {
    return;
  }
  // info 仅窗口失焦或最小化时打扰用户
  if (!shouldNotifyForWindow(sample)) {
    return;
  }
  // info 同线程同门类型窗口期去重，防重复轰炸
  if (!allowGateNotification(gate.threadId, gate.type)) {
    return;
  }
  const threadId = gate.threadId;
  try {
    winNotification({
      title: GATE_NOTIFY_TITLE,
      body: resolveGateBodyText(gate.type, gate.record),
      // info 点击通知：聚焦窗口并交由注册回调定位会话
      onClick: () => {
        focusWindowById(yunaWinId);
        try {
          clickHandler?.(yunaWinId, threadId);
        } catch {
          // info 定位回调异常静默降级（窗口聚焦已生效）
        }
      },
    });
  } catch {
    // info 通知发送失败静默降级（不影响事件投递主链路）
  }
}

/** 测试专用：重置去重状态与点击回调注册 */
export function resetIdeChatNotifyStateForTest(): void {
  clickHandler = null;
  allowGateNotification = createNotificationDeduper(GATE_NOTIFY_DEDUPE_WINDOW_MS);
}
