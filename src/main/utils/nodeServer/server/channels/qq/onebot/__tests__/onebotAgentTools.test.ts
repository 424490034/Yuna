/**
 * onebotAgentTools 测试：默认关闭、guest 只读、角色门槛与动作映射。
 */

import type { ToolSet } from 'ai';

import type { OneBotConfig } from '../../onebot.types';
import { mergeOneBotFeatureDefaults } from '../onebotFeatureGateCore';
import {
  ONEBOT_AGENT_READONLY_TOOL_NAMES,
  ONEBOT_AGENT_WRITE_TOOL_NAMES,
  createOneBotAgentToolSet,
  type OneBotAgentToolContext,
} from '../onebotAgentTools';
import { searchHistory } from '../onebotHistorySearch';

jest.mock('../onebotHistorySearch', () => ({
  searchHistory: jest.fn(),
}));

/** 可执行工具最小结构 */
interface ExecutableTool {
  execute?: (input: unknown) => Promise<unknown>;
}

/** 构造基础配置 */
function makeConfig(patch: Partial<OneBotConfig> = {}): OneBotConfig {
  return mergeOneBotFeatureDefaults({
    port: 6700,
    allowUsers: [],
    allowGroups: [],
    replyOnlyWhenMentioned: true,
    mentionAliases: [],
    ownerIds: ['10001'],
    adminIds: ['10002'],
    approvalRelayEnabled: false,
    voiceInputEnabled: false,
    voiceSttTier: 'base',
    voiceSttTierExplicit: false,
    historyArchiveEnabled: true,
    historySearchEnabled: true,
    antiRecallEnabled: true,
    spamGuardEnabled: false,
    spamGuardMaxMessages: 5,
    spamGuardWindowMs: 10000,
    sensitiveWords: [],
    quietHoursEnabled: false,
    quietHoursRange: { start: '23:00', end: '08:00', weekdaysOnly: false },
    quietHoursMode: 'notice',
    ...patch,
  });
}

/** 构造工具上下文 */
function makeContext(
  config: OneBotConfig,
  sendAction: jest.Mock = jest.fn(),
): OneBotAgentToolContext {
  return {
    config,
    accountId: 'acc-1',
    chatId: 'group:20001',
    userId: '30001',
    sendAction,
  };
}

/** 取出工具执行函数 */
function getExecute(tools: ToolSet, name: string): (input: unknown) => Promise<unknown> {
  const tool = tools[name] as unknown as ExecutableTool;
  if (!tool.execute) {
    throw new Error(`工具 ${name} 缺少 execute`);
  }
  return tool.execute;
}

describe('createOneBotAgentToolSet', () => {
  it('功能未开启时不暴露任何工具', () => {
    const tools = createOneBotAgentToolSet(makeContext(makeConfig()), 'member');
    expect(Object.keys(tools)).toHaveLength(0);
  });

  it('默认 guest 只暴露只读工具', () => {
    const config = makeConfig({ agentToolsEnabled: true });
    const tools = createOneBotAgentToolSet(makeContext(config), 'member');
    expect(Object.keys(tools).sort()).toEqual(
      [...ONEBOT_AGENT_READONLY_TOOL_NAMES].sort(),
    );
    for (const name of ONEBOT_AGENT_WRITE_TOOL_NAMES) {
      expect(tools[name]).toBeUndefined();
    }
  });

  it('member 门槛开放全部工具', () => {
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'member',
    });
    const tools = createOneBotAgentToolSet(makeContext(config), 'member');
    expect(Object.keys(tools).sort()).toEqual(
      [...ONEBOT_AGENT_READONLY_TOOL_NAMES, ...ONEBOT_AGENT_WRITE_TOOL_NAMES].sort(),
    );
  });

  it('admin 门槛拒绝普通成员', () => {
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'admin',
    });
    const tools = createOneBotAgentToolSet(makeContext(config), 'member');
    expect(Object.keys(tools)).toHaveLength(0);
  });

  it('qq_member_info 映射群成员查询动作', async () => {
    const sendAction = jest.fn().mockResolvedValue({ nickname: '小明' });
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'member',
    });
    const tools = createOneBotAgentToolSet(makeContext(config, sendAction), 'member');
    const result = await getExecute(tools, 'qq_member_info')({ user_id: 30001 });
    expect(sendAction).toHaveBeenCalledWith('get_group_member_info', {
      group_id: 20001,
      user_id: 30001,
      no_cache: false,
    });
    expect(String(result)).toContain('小明');
  });

  it('qq_face_send 发送表情消息段', async () => {
    const sendAction = jest.fn().mockResolvedValue({ message_id: 9 });
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'member',
    });
    const tools = createOneBotAgentToolSet(makeContext(config, sendAction), 'member');
    await getExecute(tools, 'qq_face_send')({ face_id: 21 });
    expect(sendAction).toHaveBeenCalledWith('send_group_msg', {
      group_id: 20001,
      message: [{ type: 'face', data: { id: '21' } }],
    });
  });

  it('qq_search_history 返回本地归档命中', async () => {
    const mockedSearch = searchHistory as jest.MockedFunction<typeof searchHistory>;
    mockedSearch.mockResolvedValue([
      { ts: 1, chatId: 'group:20001', senderName: '小明', text: '昨天的约定' },
    ]);
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'member',
    });
    const tools = createOneBotAgentToolSet(makeContext(config), 'member');
    const result = await getExecute(tools, 'qq_search_history')({ keyword: '约定' });
    expect(mockedSearch).toHaveBeenCalledWith({
      accountId: 'acc-1',
      chatId: 'group:20001',
      keyword: '约定',
      days: 7,
      limit: 10,
    });
    expect(String(result)).toContain('昨天的约定');
  });
});
