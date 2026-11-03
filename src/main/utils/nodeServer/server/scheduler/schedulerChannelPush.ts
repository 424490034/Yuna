/**
 * schedulerChannelPush — 日报渠道推送
 *
 * 目标来自既有渠道线程绑定（仅运行中适配器），出站复用 ChannelAdapter.send；
 * 推送失败独立返回，不影响线程日报落盘。
 */

import type { ChannelAdapter } from '../channels/types';
import { CHANNEL_NAMES } from '../channels/types';
import type { ChannelThreadBinding } from '../channels/threads/channelThreadCore';
import type {
  SchedulerPushTarget,
  SchedulerPushTargetOption,
} from './schedulerTypes';

/** 会话类型展示文案 */
const CHAT_KIND_LABELS: Record<string, string> = {
  direct: '私聊',
  group: '群聊',
  channel: '频道',
  unknown: '会话',
};

/** 推送依赖（可注入便于单测） */
export interface SchedulerPushDeps {
  /** 列出渠道线程绑定 */
  listBindings: () => ChannelThreadBinding[];
  /** 读取运行中适配器 */
  getAdapter: (channelType: string, accountId: string) => ChannelAdapter | undefined;
}

/** 推送结果 */
export interface SchedulerPushResult {
  /** 推送状态 */
  status: 'sent' | 'failed' | 'skipped';
  /** 失败原因 */
  error?: string;
}

/** 解析依赖：注入完整时跳过渠道注册表加载（避免测试环境拉起适配器实现） */
async function resolveDeps(
  partial?: Partial<SchedulerPushDeps>,
): Promise<SchedulerPushDeps> {
  if (partial?.listBindings && partial?.getAdapter) {
    return { listBindings: partial.listBindings, getAdapter: partial.getAdapter };
  }
  const defaults = await createDefaultDeps();
  return { ...defaults, ...(partial ?? {}) };
}

/** 构造默认依赖 */
async function createDefaultDeps(): Promise<SchedulerPushDeps> {
  const [{ channelThreadBindingStore }, { channelAdapterRegistry }] =
    await Promise.all([
      import('../channels/threads/ChannelThreadBindingStore'),
      import('../channels/ChannelAdapterRegistry'),
    ]);
  return {
    listBindings: () => channelThreadBindingStore.list(),
    getAdapter: (channelType, accountId) =>
      channelAdapterRegistry.getAdapterEntry(`${channelType}:${accountId}`)
        ?.adapter,
  };
}

/** 构造目标展示文案 */
function buildLabel(binding: ChannelThreadBinding): string {
  const channelName = CHANNEL_NAMES[binding.channelType] ?? binding.channelType;
  const kind = CHAT_KIND_LABELS[binding.chatKind] ?? '会话';
  return `${channelName} · ${kind} · ${binding.externalChatId}`;
}

/** 列出可选推送目标（去重 + 仅运行中适配器） */
export function listPushTargets(
  deps: Pick<SchedulerPushDeps, 'listBindings' | 'getAdapter'>,
): SchedulerPushTargetOption[] {
  const seen = new Set<string>();
  const options: SchedulerPushTargetOption[] = [];
  for (const binding of deps.listBindings()) {
    const key = `${binding.channelType}:${binding.accountId}:${binding.externalChatId}`;
    if (seen.has(key)) {
      continue;
    }
    if (!deps.getAdapter(binding.channelType, binding.accountId)) {
      continue;
    }
    seen.add(key);
    options.push({
      channelType: binding.channelType,
      accountId: binding.accountId,
      externalChatId: binding.externalChatId,
      chatKind: binding.chatKind,
      label: buildLabel(binding),
    });
  }
  return options;
}

/** 列出默认来源的可选推送目标（运行中渠道） */
export async function listAvailablePushTargets(): Promise<
  SchedulerPushTargetOption[]
> {
  const deps = await createDefaultDeps();
  return listPushTargets(deps);
}

/** 推送日报文本到目标会话 */
export async function pushSchedulerReport(params: {
  target: SchedulerPushTarget | null;
  text: string;
  deps?: Partial<SchedulerPushDeps>;
}): Promise<SchedulerPushResult> {
  const { target, text } = params;
  if (!target || !text.trim()) {
    return { status: 'skipped' };
  }
  const deps = await resolveDeps(params.deps);
  const adapter = deps.getAdapter(target.channelType, target.accountId);
  if (!adapter) {
    return { status: 'failed', error: '渠道未运行' };
  }
  try {
    await adapter.send({
      channelType: target.channelType,
      externalChatId: target.externalChatId,
      content: { type: 'text', text },
      isStreaming: false,
      // info 用户显式配置的定时推送，绕过安静时段且不合成语音
      bypassQuietHours: true,
      suppressVoice: true,
    });
    return { status: 'sent' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: 'failed', error: message };
  }
}
