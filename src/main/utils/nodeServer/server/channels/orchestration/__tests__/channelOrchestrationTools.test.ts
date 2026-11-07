/**
 * channelOrchestrationTools 测试 — 验证私聊/白名单双门禁与工具输出。
 */

import type { ToolSet } from 'ai';
import { buildChannelOrchestrationTools } from '../channelOrchestrationTools';
import type { ChannelOrchestrationToolContext } from '../channelOrchestrationTools';
import { createEmptyBotRuntimeProfile } from '../../../../../aiRuntime/ide/chat/botRuntimeCore';
import type { InboundMessage } from '../../types';

/** 可执行工具 */
interface ExecutableTool {
  execute?: (input: unknown) => Promise<unknown>;
}

/** 取出执行函数 */
function getExecute(tools: ToolSet, name: string): (input: unknown) => Promise<unknown> {
  const tool = tools[name] as unknown as ExecutableTool;
  if (!tool.execute) {
    throw new Error(`工具 ${name} 缺少 execute`);
  }
  return tool.execute;
}

/** 构造私聊消息 */
function message(): InboundMessage {
  return {
    channelType: 'qq',
    externalChatId: 'c2c:user-1',
    externalMessageId: 'm-1',
    externalUserId: 'user-1',
    senderName: 'Sir',
    parts: [{ type: 'text', text: '列出工作区' }],
    receivedAt: 1,
    chatKind: 'direct',
  };
}

/** 构造工具上下文 */
function context(overrides: Partial<ChannelOrchestrationToolContext> = {}): ChannelOrchestrationToolContext {
  return {
    accountId: 'bot-1',
    message: message(),
    profile: {
      ...createEmptyBotRuntimeProfile(),
      ownerIds: ['user-1'],
    },
    chatKind: 'direct',
    supervisorThreadId: 'supervisor-1',
    service: {
      listWorkspaces: () => [
        { root: 'D:/work/main', name: 'main', isCurrent: true },
      ],
    } as never,
    ...overrides,
  };
}

describe('buildChannelOrchestrationTools 门禁', () => {
  it('私聊 owner 返回完整工具集', () => {
    const tools = buildChannelOrchestrationTools(context());
    expect(tools).not.toBeNull();
    expect(Object.keys(tools ?? {}).sort()).toEqual([
      'task_cancel',
      'task_status',
      'thread_create',
      'thread_list',
      'thread_read',
      'thread_send',
      'workspace_list',
    ]);
  });

  it('群聊不注入工具', () => {
    expect(
      buildChannelOrchestrationTools(context({ chatKind: 'group' })),
    ).toBeNull();
  });

  it('无 owner/白名单不注入工具', () => {
    expect(
      buildChannelOrchestrationTools(
        context({ profile: createEmptyBotRuntimeProfile() }),
      ),
    ).toBeNull();
  });

  it('handler 二次校验群聊并拒绝', async () => {
    const ctx = context();
    const tools = buildChannelOrchestrationTools(ctx);
    expect(tools).not.toBeNull();
    ctx.chatKind = 'group';
    const output = await getExecute(tools as ToolSet, 'workspace_list')({});
    expect(JSON.parse(String(output))).toEqual({
      ok: false,
      error: '工作区编排仅私聊且仅白名单用户可用',
    });
  });

  it('workspace_list 返回已登记工作区', async () => {
    const tools = buildChannelOrchestrationTools(context());
    const output = await getExecute(tools as ToolSet, 'workspace_list')({});
    expect(JSON.parse(String(output))).toEqual({
      ok: true,
      workspaces: [{ root: 'D:/work/main', name: 'main', isCurrent: true }],
    });
  });
});
