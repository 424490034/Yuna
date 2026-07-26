/**
 * @jest-environment node
 */
// info P2-2: Agent 自治工具单元测试
// info 覆盖 cron/notify/config 三个自治工具的处理逻辑

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock Gateway 管理器(动态 import 的路径)
jest.mock('../../../../../nodeServer/server/openclaw/instance', () => ({
  getGatewayManager: jest.fn(),
}));

// info mock IPC 广播
jest.mock('../../../../../nodeServer/utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));

// info mock Agent 数据服务
jest.mock('../../../../../../data/services/AgentService', () => ({
  agentDataService: {
    getAgent: jest.fn(),
    updateAgent: jest.fn(),
  },
}));

// info mock 渠道数据服务
jest.mock('../../../../../../data/services/AgentChannelService', () => ({
  agentChannelService: {
    getChannel: jest.fn(),
    listChannels: jest.fn(),
    createChannel: jest.fn(),
    updateChannel: jest.fn(),
    deleteChannel: jest.fn(),
  },
}));

// info mock 渠道业务编排服务
jest.mock('../../../../../../data/services/AgentChannelWorkflowService', () => ({
  agentChannelWorkflowService: {
    createChannel: jest.fn(),
    updateChannel: jest.fn(),
    deleteChannel: jest.fn(),
  },
}));

// info mock 渠道适配器注册表
jest.mock('../../../../../nodeServer/server/channels/ChannelAdapterRegistry', () => ({
  channelAdapterRegistry: {
    startChannel: jest.fn(),
    stopChannel: jest.fn(),
  },
}));

import {
  parseDurationToMinutes,
  buildCronSchedule,
  handleCronAction,
  handleNotifyAction,
  handleConfigAction,
  createAgentToolsServer,
  buildAgentToolsGuidance,
  CRON_TOOL_NAME,
  NOTIFY_TOOL_NAME,
  CONFIG_TOOL_NAME,
  AGENT_TOOL_NAMES,
  type AgentToolContext,
} from '../index';
import { getGatewayManager } from '../../../../../nodeServer/server/openclaw/instance';
import { broadcastToAllWindows } from '../../../../../nodeServer/utils/ipcBroadcast';
import { agentDataService } from '../../../../../../data/services/AgentService';
import { agentChannelService } from '../../../../../../data/services/AgentChannelService';
import { agentChannelWorkflowService } from '../../../../../../data/services/AgentChannelWorkflowService';
import { channelAdapterRegistry } from '../../../../../nodeServer/server/channels/ChannelAdapterRegistry';

// info 测试用 Agent 上下文
const testContext: AgentToolContext = {
  agentId: 'test-agent-1',
  workspacePath: '/tmp/test-workspace',
  sourceChannelId: 'channel-1',
};

// info 每个测试后清理 mock
afterEach(() => {
  jest.clearAllMocks();
});

// info ============ 辅助函数测试 ============

describe('P2-2: parseDurationToMinutes 时长解析', () => {
  // info 测试用例 1: 纯分钟
  it('30m 解析为 30 分钟', () => {
    expect(parseDurationToMinutes('30m')).toBe(30);
  });

  // info 测试用例 2: 纯小时
  it('2h 解析为 120 分钟', () => {
    expect(parseDurationToMinutes('2h')).toBe(120);
  });

  // info 测试用例 3: 小时+分钟组合
  it('1h30m 解析为 90 分钟', () => {
    expect(parseDurationToMinutes('1h30m')).toBe(90);
  });

  // info 测试用例 4: 纯数字视为分钟
  it('45 解析为 45 分钟', () => {
    expect(parseDurationToMinutes('45')).toBe(45);
  });

  // info 测试用例 5: 无效格式抛出错误
  it('无效格式抛出错误', () => {
    expect(() => parseDurationToMinutes('abc')).toThrow('无效的时长格式');
  });
});

describe('P2-2: buildCronSchedule 调度配置构建', () => {
  // info 测试用例 1: cron 表达式
  it('cron 表达式生成 kind=cron', () => {
    const schedule = buildCronSchedule({ cron: '0 9 * * 1-5' });
    expect(schedule.kind).toBe('cron');
    expect(schedule.expr).toBe('0 9 * * 1-5');
  });

  // info 测试用例 2: 间隔时长
  it('every 间隔时长生成 kind=interval 和 everyMs', () => {
    const schedule = buildCronSchedule({ every: '30m' });
    expect(schedule.kind).toBe('interval');
    expect(schedule.everyMs).toBe(30 * 60_000);
  });

  // info 测试用例 3: 一次性时间戳
  it('at 时间戳生成 kind=once', () => {
    const schedule = buildCronSchedule({ at: '2024-01-15T14:30:00+08:00' });
    expect(schedule.kind).toBe('once');
    expect(schedule.at).toBe('2024-01-15T14:30:00+08:00');
  });

  // info 测试用例 4: 无调度字段抛出错误
  it('无调度字段抛出错误', () => {
    expect(() => buildCronSchedule({})).toThrow("必须提供 'cron'、'every' 或 'at' 之一");
  });

  // info 测试用例 5: 多个调度字段抛出错误
  it('多个调度字段抛出错误', () => {
    expect(() => buildCronSchedule({ cron: '0 9 * * *', every: '30m' })).toThrow('三选一');
  });

  // info 测试用例 6: 无效时间戳抛出错误
  it('无效时间戳抛出错误', () => {
    expect(() => buildCronSchedule({ at: 'invalid-date' })).toThrow('无效的时间戳');
  });
});

// info ============ cron 工具测试 ============

describe('P2-2: handleCronAction cron 工具', () => {
  // info 测试用例 1: add 操作创建任务成功
  it('add 操作调用 Gateway rpc cron.add 创建任务', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ id: 'job-1', name: 'test-job' });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await handleCronAction(testContext, {
      action: 'add',
      name: '每日报告',
      message: '生成今日工作总结',
      cron: '0 9 * * 1-5',
    });

    expect(mockRpc).toHaveBeenCalledWith('cron.add', expect.objectContaining({
      name: '每日报告',
      payload: { kind: 'agentTurn', message: '生成今日工作总结' },
      agentId: 'test-agent-1',
    }));
    expect(result.content[0].text).toContain('任务已创建');
    expect(result.content[0].text).toContain('job-1');
  });

  // info 测试用例 2: add 操作缺少 name 参数
  it('add 操作缺少 name 返回错误', async () => {
    const result = await handleCronAction(testContext, {
      action: 'add',
      message: 'test',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain("需要提供 name 参数");
  });

  // info 测试用例 3: add 操作缺少 message 参数
  it('add 操作缺少 message 返回错误', async () => {
    const result = await handleCronAction(testContext, {
      action: 'add',
      name: 'test',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain("需要提供 message 参数");
  });

  // info 测试用例 4: add 操作缺少调度配置
  it('add 操作缺少调度配置返回错误', async () => {
    const result = await handleCronAction(testContext, {
      action: 'add',
      name: 'test',
      message: 'test',
    });

    expect(result.content[0].text).toContain("必须提供");
  });

  // info 测试用例 5: list 操作列出任务
  it('list 操作返回任务列表', async () => {
    const mockRpc = jest.fn().mockResolvedValue({
      jobs: [{ id: 'job-1', name: 'task1' }, { id: 'job-2', name: 'task2' }],
    });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await handleCronAction(testContext, { action: 'list' });

    expect(mockRpc).toHaveBeenCalledWith('cron.list', { includeDisabled: true });
    expect(result.content[0].text).toContain('2 个任务');
  });

  // info 测试用例 6: list 操作空任务列表
  it('list 操作空任务列表返回提示', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ jobs: [] });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await handleCronAction(testContext, { action: 'list' });

    expect(result.content[0].text).toContain('没有定时任务');
  });

  // info 测试用例 7: remove 操作删除任务
  it('remove 操作调用 Gateway rpc cron.remove', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ ok: true });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await handleCronAction(testContext, {
      action: 'remove',
      id: 'job-1',
    });

    expect(mockRpc).toHaveBeenCalledWith('cron.remove', { id: 'job-1' });
    expect(result.content[0].text).toContain('已删除');
  });

  // info 测试用例 8: remove 操作缺少 id
  it('remove 操作缺少 id 返回错误', async () => {
    const result = await handleCronAction(testContext, { action: 'remove' });

    expect(result.content[0].text).toContain("需要提供 id 参数");
  });

  // info 测试用例 9: Gateway 不可用时返回错误
  it('Gateway 不可用时返回错误消息', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue(null);

    const result = await handleCronAction(testContext, { action: 'list' });

    expect(result.content[0].text).toContain('Gateway 管理器不可用');
  });

  // info 测试用例 10: rpc 调用失败时返回错误
  it('rpc 调用失败时返回错误消息', async () => {
    const mockRpc = jest.fn().mockRejectedValue(new Error('网络错误'));
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await handleCronAction(testContext, { action: 'list' });

    expect(result.content[0].text).toContain('列出任务失败');
    expect(result.content[0].text).toContain('网络错误');
  });

  // info 测试用例 11: 未知操作
  it('未知操作返回错误', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: jest.fn() });

    const result = await handleCronAction(testContext, {
      action: 'unknown' as 'add',
    });

    expect(result.content[0].text).toContain('未知操作');
  });
});

// info ============ notify 工具测试 ============

describe('P2-2: handleNotifyAction notify 工具', () => {
  // info 测试用例 1: 发送 info 级别通知
  it('发送 info 级别通知,调用 IPC 广播', async () => {
    const result = await handleNotifyAction(testContext, {
      message: '任务完成',
    });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      'agent:notification',
      expect.objectContaining({
        agentId: 'test-agent-1',
        message: '任务完成',
        level: 'info',
      }),
    );
    expect(result.content[0].text).toContain('通知已发送');
    expect(result.content[0].text).toContain('level=info');
  });

  // info 测试用例 2: 发送 warn 级别通知
  it('发送 warn 级别通知', async () => {
    const result = await handleNotifyAction(testContext, {
      message: '警告消息',
      level: 'warn',
    });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      'agent:notification',
      expect.objectContaining({ level: 'warn' }),
    );
    expect(result.content[0].text).toContain('level=warn');
  });

  // info 测试用例 3: 发送 error 级别通知
  it('发送 error 级别通知', async () => {
    await handleNotifyAction(testContext, {
      message: '错误发生',
      level: 'error',
    });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      'agent:notification',
      expect.objectContaining({ level: 'error' }),
    );
  });

  // info 测试用例 4: 缺少 message 参数
  it('缺少 message 参数返回错误', async () => {
    const result = await handleNotifyAction(testContext, {});

    expect(result.content[0].text).toContain("需要提供 'message' 参数");
  });

  // info 测试用例 5: 空白 message 参数
  it('空白 message 参数返回错误', async () => {
    const result = await handleNotifyAction(testContext, { message: '   ' });

    expect(result.content[0].text).toContain("需要提供 'message' 参数");
  });
});

// info ============ config 工具测试 ============

describe('P2-2: handleConfigAction config 工具', () => {
  // info 测试用例 1: status 操作返回当前配置
  it('status 操作返回 Agent 配置摘要', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      name: 'TestAgent',
      model: 'gpt-4',
      planModel: 'gpt-4',
      smallModel: 'gpt-3.5-turbo',
      configuration: { permissionMode: 'plan' },
    });

    const result = await handleConfigAction(testContext, { action: 'status' });

    expect(agentDataService.getAgent).toHaveBeenCalledWith('test-agent-1');
    expect(result.content[0].text).toContain('TestAgent');
    expect(result.content[0].text).toContain('gpt-4');
    expect(result.content[0].text).toContain('plan');
  });

  // info 测试用例 2: status 操作 Agent 不存在
  it('status 操作 Agent 不存在返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue(undefined);

    const result = await handleConfigAction(testContext, { action: 'status' });

    expect(result.content[0].text).toContain('Agent 不存在');
  });

  // info 测试用例 3: rename 操作更新名称
  it('rename 操作调用 updateAgent 更新名称', async () => {
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1', name: 'NewName' });

    const result = await handleConfigAction(testContext, {
      action: 'rename',
      name: 'NewName',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith('test-agent-1', { name: 'NewName' });
    expect(result.content[0].text).toContain('NewName');
  });

  // info 测试用例 4: rename 操作缺少 name
  it('rename 操作缺少 name 返回错误', async () => {
    const result = await handleConfigAction(testContext, { action: 'rename' });

    expect(result.content[0].text).toContain("需要提供 name 参数");
  });

  // info 测试用例 5: rename 操作空白 name
  it('rename 操作空白 name 返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'rename',
      name: '   ',
    });

    expect(result.content[0].text).toContain("需要提供 name 参数");
  });

  // info 测试用例 6: 未知操作
  it('未知操作返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'unknown' as 'status',
    });

    expect(result.content[0].text).toContain('未知操作');
  });
});

// info ============ MCP Server 创建测试 ============

describe('P2-2: createAgentToolsServer MCP Server', () => {
  // info 测试用例 1: 创建 server 成功
  it('创建 MCP Server 实例成功', async () => {
    const server = await createAgentToolsServer(testContext);
    expect(server).toBeDefined();
    expect(server.server).toBeDefined();
  });
});

// info ============ config get/set 工具测试 ============

describe('P1-A: config get/set 配置项读写', () => {
  // info 测试用例 1: get 操作读取已存在的配置键
  it('get 操作返回指定键的值', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: { permissionMode: 'plan', customKey: 'customValue' },
    });

    const result = await handleConfigAction(testContext, {
      action: 'get',
      name: 'customKey',
    });

    expect(result.content[0].text).toContain('customKey');
    expect(result.content[0].text).toContain('customValue');
  });

  // info 测试用例 2: get 操作缺少 name 参数
  it('get 操作缺少 name 返回错误', async () => {
    const result = await handleConfigAction(testContext, { action: 'get' });

    expect(result.content[0].text).toContain("需要提供 name 参数");
  });

  // info 测试用例 3: set 操作写入字符串值
  it('set 操作写入字符串值到 configuration', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1' });

    const result = await handleConfigAction(testContext, {
      action: 'set',
      name: 'permissionMode',
      value: 'bypassPermissions',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      { configuration: { permissionMode: 'bypassPermissions' } },
    );
    expect(result.content[0].text).toContain('配置已更新');
    expect(result.content[0].text).toContain('bypassPermissions');
  });

  // info 测试用例 4: set 操作写入 JSON 值
  it('set 操作写入 JSON 解析后的值', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1' });

    await handleConfigAction(testContext, {
      action: 'set',
      name: 'thresholds',
      value: '{"max": 10, "enabled": true}',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      { configuration: { thresholds: { max: 10, enabled: true } } },
    );
  });

  // info 测试用例 5: set 操作缺少 value 参数
  it('set 操作缺少 value 返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'set',
      name: 'someKey',
    });

    expect(result.content[0].text).toContain("需要提供 value 参数");
  });

  // info 测试用例 6: get 操作 Agent 不存在
  it('get 操作 Agent 不存在返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue(undefined);

    const result = await handleConfigAction(testContext, {
      action: 'get',
      name: 'anyKey',
    });

    expect(result.content[0].text).toContain('Agent 不存在');
  });
});

// info ============ config status 含渠道列表测试 ============

describe('P1-A: config status 附带渠道列表', () => {
  // info 测试用例 1: status 操作附带渠道列表
  it('status 操作返回当前 Agent 的渠道列表', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      name: 'TestAgent',
      model: 'gpt-4',
      configuration: { permissionMode: 'plan' },
    });
    (agentChannelService.listChannels as jest.Mock).mockReturnValue([
      { id: 'ch-1', type: 'telegram', name: 'TG Bot', agentId: 'test-agent-1', isActive: true, config: {} },
      { id: 'ch-2', type: 'feishu', name: 'Feishu', agentId: 'test-agent-1', isActive: false, config: {} },
    ]);

    const result = await handleConfigAction(testContext, { action: 'status' });

    expect(agentChannelService.listChannels).toHaveBeenCalledWith({ agentId: 'test-agent-1' });
    const text = result.content[0].text;
    expect(text).toContain('telegram');
    expect(text).toContain('feishu');
    expect(text).toContain('TG Bot');
    expect(text).toContain('bootstrapCompleted');
  });

  // info 测试用例 2: 渠道服务查询失败时降级,仅返回 Agent 配置
  it('渠道列表查询抛错时不影响 status 主流程', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      name: 'TestAgent',
      configuration: {},
    });
    (agentChannelService.listChannels as jest.Mock).mockImplementation(() => {
      throw new Error('DB error');
    });

    const result = await handleConfigAction(testContext, { action: 'status' });

    expect(result.content[0].text).toContain('TestAgent');
  });
});

// info ============ add_channel 通道创建测试 ============

describe('P1-A: config add_channel 创建渠道', () => {
  // info 测试用例 1: 成功创建渠道
  it('提供完整参数时调用 workflow.createChannel', async () => {
    (agentChannelWorkflowService.createChannel as jest.Mock).mockResolvedValue({
      id: 'new-ch-1',
      type: 'telegram',
      name: 'My Bot',
      isActive: true,
    });

    const result = await handleConfigAction(testContext, {
      action: 'add_channel',
      type: 'telegram',
      name: 'My Bot',
      config: { token: '123:abc' },
    });

    expect(agentChannelWorkflowService.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'telegram',
        name: 'My Bot',
        agentId: 'test-agent-1',
        config: { token: '123:abc' },
        isActive: true,
      }),
    );
    expect(result.content[0].text).toContain('new-ch-1');
    expect(result.content[0].text).toContain('渠道已创建');
  });

  // info 测试用例 2: 缺少 type 参数
  it('缺少 type 返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'add_channel',
      name: 'Bot',
      config: { token: 'x' },
    });

    expect(result.content[0].text).toContain("需要提供 type 参数");
  });

  // info 测试用例 3: 缺少 name 参数
  it('缺少 name 返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'add_channel',
      type: 'telegram',
      config: { token: 'x' },
    });

    expect(result.content[0].text).toContain("需要提供 name 参数");
  });

  // info 测试用例 4: 缺少 config 参数
  it('缺少 config 返回错误', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'add_channel',
      type: 'telegram',
      name: 'Bot',
    });

    expect(result.content[0].text).toContain("需要提供 config 参数");
  });

  // info 测试用例 5: createChannel 抛错时返回错误消息
  it('createChannel 抛错时返回失败消息', async () => {
    (agentChannelWorkflowService.createChannel as jest.Mock).mockRejectedValue(
      new Error('连接失败'),
    );

    const result = await handleConfigAction(testContext, {
      action: 'add_channel',
      type: 'telegram',
      name: 'Bot',
      config: { token: 'x' },
    });

    expect(result.content[0].text).toContain('创建渠道失败');
    expect(result.content[0].text).toContain('连接失败');
  });
});

// info ============ update_channel 通道更新测试 ============

describe('P1-A: config update_channel 更新渠道', () => {
  beforeEach(() => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      type: 'telegram',
      name: 'Old Name',
      agentId: 'test-agent-1',
      config: { token: 'old' },
      isActive: true,
    });
    (agentChannelWorkflowService.updateChannel as jest.Mock).mockResolvedValue({
      id: 'ch-1',
    });
  });

  // info 测试用例 1: 成功更新渠道名称
  it('更新渠道名称时调用 workflow.updateChannel', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'update_channel',
      channel_id: 'ch-1',
      name: 'New Name',
    });

    expect(agentChannelWorkflowService.updateChannel).toHaveBeenCalledWith(
      'ch-1',
      expect.objectContaining({ name: 'New Name' }),
    );
    expect(result.content[0].text).toContain('已更新');
  });

  // info 测试用例 2: 缺少 channel_id
  it('缺少 channel_id 返回错误', async () => {
    const result = await handleConfigAction(testContext, { action: 'update_channel' });

    expect(result.content[0].text).toContain("需要提供 channel_id 参数");
  });

  // info 测试用例 3: 渠道不属于当前 Agent
  it('渠道 agentId 不匹配时返回不存在', async () => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      agentId: 'other-agent',
      type: 'telegram',
      name: 'X',
      config: {},
      isActive: true,
    });

    const result = await handleConfigAction(testContext, {
      action: 'update_channel',
      channel_id: 'ch-1',
      name: 'New',
    });

    expect(result.content[0].text).toContain('渠道不存在');
  });

  // info 测试用例 4: 渠道不存在
  it('渠道不存在时返回错误', async () => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue(undefined);

    const result = await handleConfigAction(testContext, {
      action: 'update_channel',
      channel_id: 'missing',
    });

    expect(result.content[0].text).toContain('渠道不存在');
  });

  // info 测试用例 5: config 合并而非替换
  it('config 字段与现有配置合并', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'update_channel',
      channel_id: 'ch-1',
      config: { newKey: 'newValue' },
    });

    expect(agentChannelWorkflowService.updateChannel).toHaveBeenCalledWith(
      'ch-1',
      expect.objectContaining({
        config: expect.objectContaining({
          token: 'old',
          newKey: 'newValue',
        }),
      }),
    );
    expect(result.content[0].text).toContain('已更新');
  });
});

// info ============ remove_channel 通道删除测试 ============

describe('P1-A: config remove_channel 删除渠道', () => {
  beforeEach(() => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      type: 'telegram',
      name: 'TG Bot',
      agentId: 'test-agent-1',
      config: {},
      isActive: true,
    });
    (agentChannelWorkflowService.deleteChannel as jest.Mock).mockResolvedValue(undefined);
  });

  // info 测试用例 1: 成功删除渠道
  it('删除归属当前 Agent 的渠道', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'remove_channel',
      channel_id: 'ch-1',
    });

    expect(agentChannelWorkflowService.deleteChannel).toHaveBeenCalledWith('ch-1');
    expect(result.content[0].text).toContain('已移除');
    expect(result.content[0].text).toContain('TG Bot');
  });

  // info 测试用例 2: 缺少 channel_id
  it('缺少 channel_id 返回错误', async () => {
    const result = await handleConfigAction(testContext, { action: 'remove_channel' });

    expect(result.content[0].text).toContain("需要提供 channel_id 参数");
  });

  // info 测试用例 3: 渠道不属于当前 Agent
  it('渠道 agentId 不匹配时返回不存在', async () => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      agentId: 'other',
      type: 'telegram',
      name: 'X',
      config: {},
      isActive: true,
    });

    const result = await handleConfigAction(testContext, {
      action: 'remove_channel',
      channel_id: 'ch-1',
    });

    expect(agentChannelWorkflowService.deleteChannel).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain('渠道不存在');
  });
});

// info ============ reconnect_channel 重连测试 ============

describe('P1-A: config reconnect_channel 重连渠道', () => {
  beforeEach(() => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      type: 'telegram',
      name: 'TG Bot',
      agentId: 'test-agent-1',
      config: { accountId: 'acc-1', token: 'xxx' },
      isActive: true,
    });
    (channelAdapterRegistry.stopChannel as jest.Mock).mockResolvedValue(undefined);
    (channelAdapterRegistry.startChannel as jest.Mock).mockResolvedValue(undefined);
  });

  // info 测试用例 1: 成功重连渠道
  it('重连时先停止后启动适配器', async () => {
    const result = await handleConfigAction(testContext, {
      action: 'reconnect_channel',
      channel_id: 'ch-1',
    });

    expect(channelAdapterRegistry.stopChannel).toHaveBeenCalledWith('telegram', 'acc-1');
    expect(channelAdapterRegistry.startChannel).toHaveBeenCalled();
    expect(result.content[0].text).toContain('已重连');
  });

  // info 测试用例 2: 配置无 accountId 时回退到渠道 ID
  it('config 无 accountId 时回退使用 channelId 停止', async () => {
    (agentChannelService.getChannel as jest.Mock).mockReturnValue({
      id: 'ch-1',
      type: 'telegram',
      name: 'X',
      agentId: 'test-agent-1',
      config: {},
      isActive: true,
    });

    await handleConfigAction(testContext, {
      action: 'reconnect_channel',
      channel_id: 'ch-1',
    });

    expect(channelAdapterRegistry.stopChannel).toHaveBeenCalledWith('telegram', 'ch-1');
  });

  // info 测试用例 3: 缺少 channel_id
  it('缺少 channel_id 返回错误', async () => {
    const result = await handleConfigAction(testContext, { action: 'reconnect_channel' });

    expect(result.content[0].text).toContain("需要提供 channel_id 参数");
  });

  // info 测试用例 4: startChannel 抛错时返回失败消息
  it('适配器重连抛错时返回失败消息', async () => {
    (channelAdapterRegistry.startChannel as jest.Mock).mockRejectedValue(
      new Error('网络不通'),
    );

    const result = await handleConfigAction(testContext, {
      action: 'reconnect_channel',
      channel_id: 'ch-1',
    });

    expect(result.content[0].text).toContain('重连渠道失败');
    expect(result.content[0].text).toContain('网络不通');
  });
});

// info ============ bootstrap 完成与重置测试 ============

describe('P1-A: config complete_bootstrap / reset_bootstrap', () => {
  // info 测试用例 1: complete_bootstrap 设置 bootstrap_completed=true
  it('complete_bootstrap 标记 configuration.bootstrap_completed=true', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: { permissionMode: 'plan' },
    });
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1' });

    const result = await handleConfigAction(testContext, { action: 'complete_bootstrap' });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      { configuration: { permissionMode: 'plan', bootstrap_completed: true } },
    );
    expect(result.content[0].text).toContain('已标记完成');
  });

  // info 测试用例 2: reset_bootstrap 设置 bootstrap_completed=false
  it('reset_bootstrap 标记 configuration.bootstrap_completed=false', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: { bootstrap_completed: true },
    });
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1' });

    const result = await handleConfigAction(testContext, { action: 'reset_bootstrap' });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      { configuration: { bootstrap_completed: false } },
    );
    expect(result.content[0].text).toContain('已重置');
  });

  // info 测试用例 3: Agent 不存在时返回错误
  it('complete_bootstrap Agent 不存在返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue(undefined);

    const result = await handleConfigAction(testContext, { action: 'complete_bootstrap' });

    expect(result.content[0].text).toContain('Agent 不存在');
  });

  // info 测试用例 4: 无 configuration 字段时自动初始化
  it('Agent 无 configuration 字段时 complete_bootstrap 初始化并标记', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
    });
    (agentDataService.updateAgent as jest.Mock).mockReturnValue({ id: 'test-agent-1' });

    await handleConfigAction(testContext, { action: 'complete_bootstrap' });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      { configuration: { bootstrap_completed: true } },
    );
  });
});

// info ============ 指导段落更新测试 ============

describe('P1-A: buildAgentToolsGuidance 包含新增功能', () => {
  it('指导段落包含通道管理操作', () => {
    const guidance = buildAgentToolsGuidance();
    expect(guidance).toContain('add_channel');
    expect(guidance).toContain('update_channel');
    expect(guidance).toContain('remove_channel');
    expect(guidance).toContain('reconnect_channel');
  });

  it('指导段落包含 bootstrap 操作', () => {
    const guidance = buildAgentToolsGuidance();
    expect(guidance).toContain('complete_bootstrap');
    expect(guidance).toContain('reset_bootstrap');
  });

  it('指导段落包含 get/set 操作', () => {
    const guidance = buildAgentToolsGuidance();
    expect(guidance).toContain('get');
    expect(guidance).toContain('set');
  });
});

// info ============ 常量和指导函数测试 ============

describe('P2-2: 常量和指导函数', () => {
  // info 测试用例 1: 工具名常量
  it('AGENT_TOOL_NAMES 包含 cron/notify/config', () => {
    expect(AGENT_TOOL_NAMES).toContain(CRON_TOOL_NAME);
    expect(AGENT_TOOL_NAMES).toContain(NOTIFY_TOOL_NAME);
    expect(AGENT_TOOL_NAMES).toContain(CONFIG_TOOL_NAME);
    expect(AGENT_TOOL_NAMES).toHaveLength(3);
  });

  // info 测试用例 2: 工具名值
  it('工具名常量值为字符串', () => {
    expect(CRON_TOOL_NAME).toBe('cron');
    expect(NOTIFY_TOOL_NAME).toBe('notify');
    expect(CONFIG_TOOL_NAME).toBe('config');
  });

  // info 测试用例 3: 指导段落包含三个工具
  it('buildAgentToolsGuidance 返回包含三个工具的指导段落', () => {
    const guidance = buildAgentToolsGuidance();
    expect(guidance).toContain('cron');
    expect(guidance).toContain('notify');
    expect(guidance).toContain('config');
    expect(guidance).toContain('自治工具使用指导');
  });
});
