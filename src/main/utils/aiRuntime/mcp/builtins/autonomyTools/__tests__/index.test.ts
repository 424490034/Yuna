/**
 * @jest-environment node
 */
// info Agent 自主工具 MCP Server 单元测试
// info 覆盖 cron_create/cron_list/cron_delete/cron_trigger/notify/config_get/config_set 工具核心逻辑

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

import {
  parseDurationToMinutes,
  buildCronSchedule,
  executeCronCreate,
  executeCronList,
  executeCronDelete,
  executeCronTrigger,
  executeNotify,
  executeConfigGet,
  executeConfigSet,
  createCherryAutonomyToolsServer,
  buildCherryAutonomyToolsGuidance,
  CHERRY_AUTONOMY_TOOL_NAMES,
  CRON_CREATE_TOOL_NAME,
  CRON_LIST_TOOL_NAME,
  CRON_DELETE_TOOL_NAME,
  CRON_TRIGGER_TOOL_NAME,
  NOTIFY_TOOL_NAME,
  CONFIG_GET_TOOL_NAME,
  CONFIG_SET_TOOL_NAME,
  type CherryAutonomyContext,
} from '../index';
import { getGatewayManager } from '../../../../../nodeServer/server/openclaw/instance';
import { broadcastToAllWindows } from '../../../../../nodeServer/utils/ipcBroadcast';
import { agentDataService } from '../../../../../../data/services/AgentService';

// info 测试用 Agent 上下文
const testContext: CherryAutonomyContext = {
  agentId: 'test-agent-1',
  workspacePath: '/tmp/test-workspace',
  sourceChannelId: 'channel-1',
};

// info 每个测试后清理 mock
afterEach(() => {
  jest.clearAllMocks();
});

// info ============ 辅助函数测试 ============

describe('CherryAutonomyTools: parseDurationToMinutes 时长解析', () => {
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

describe('CherryAutonomyTools: buildCronSchedule 调度配置构建', () => {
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

// info ============ cron_create 工具测试 ============

describe('CherryAutonomyTools: executeCronCreate', () => {
  // info 测试用例 1: 创建任务成功
  it('调用 Gateway rpc cron.add 创建任务', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ id: 'job-1', name: 'test-job' });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronCreate(testContext, {
      name: '每日报告',
      message: '生成今日工作总结',
      cron: '0 9 * * 1-5',
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'cron.add',
      expect.objectContaining({
        name: '每日报告',
        payload: { kind: 'agentTurn', message: '生成今日工作总结' },
        agentId: 'test-agent-1',
        schedule: { kind: 'cron', expr: '0 9 * * 1-5' },
        enabled: true,
        sessionTarget: 'isolated',
      }),
    );
    expect(result.content[0].text).toContain('任务已创建');
    expect(result.content[0].text).toContain('job-1');
  });

  // info 测试用例 2: 缺少 name 参数
  it('缺少 name 返回错误', async () => {
    const result = await executeCronCreate(testContext, {
      name: '',
      message: 'test',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain("'name' 参数不能为空");
  });

  // info 测试用例 3: 缺少 message 参数
  it('缺少 message 返回错误', async () => {
    const result = await executeCronCreate(testContext, {
      name: 'test',
      message: '',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain("'message' 参数不能为空");
  });

  // info 测试用例 4: 缺少调度配置
  it('缺少调度配置返回错误', async () => {
    const result = await executeCronCreate(testContext, {
      name: 'test',
      message: 'test',
    });

    expect(result.content[0].text).toContain('必须提供');
  });

  // info 测试用例 5: 多个调度字段返回错误
  it('多个调度字段返回错误', async () => {
    const result = await executeCronCreate(testContext, {
      name: 'test',
      message: 'test',
      cron: '0 9 * * *',
      every: '30m',
    });

    expect(result.content[0].text).toContain('三选一');
  });

  // info 测试用例 6: every 间隔时长生成 interval 调度
  it('every 间隔时长生成 interval 调度', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ id: 'job-2' });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    await executeCronCreate(testContext, {
      name: '定时任务',
      message: '执行',
      every: '2h',
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'cron.add',
      expect.objectContaining({
        schedule: { kind: 'interval', everyMs: 120 * 60_000 },
      }),
    );
  });

  // info 测试用例 7: at 一次性时间戳生成 once 调度
  it('at 一次性时间戳生成 once 调度', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ id: 'job-3' });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    await executeCronCreate(testContext, {
      name: '一次性任务',
      message: '执行',
      at: '2024-12-25T00:00:00+08:00',
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'cron.add',
      expect.objectContaining({
        schedule: { kind: 'once', at: '2024-12-25T00:00:00+08:00' },
      }),
    );
  });

  // info 测试用例 8: Gateway 不可用时返回错误
  it('Gateway 不可用时返回错误消息', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue(null);

    const result = await executeCronCreate(testContext, {
      name: 'test',
      message: 'test',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain('Gateway 管理器不可用');
  });

  // info 测试用例 9: rpc 调用失败时返回错误
  it('rpc 调用失败时返回错误消息', async () => {
    const mockRpc = jest.fn().mockRejectedValue(new Error('网络错误'));
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronCreate(testContext, {
      name: 'test',
      message: 'test',
      cron: '0 9 * * *',
    });

    expect(result.content[0].text).toContain('创建任务失败');
    expect(result.content[0].text).toContain('网络错误');
  });
});

// info ============ cron_list 工具测试 ============

describe('CherryAutonomyTools: executeCronList', () => {
  // info 测试用例 1: 返回任务列表
  it('返回任务列表', async () => {
    const mockRpc = jest.fn().mockResolvedValue({
      jobs: [{ id: 'job-1', name: 'task1' }, { id: 'job-2', name: 'task2' }],
    });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronList(testContext);

    expect(mockRpc).toHaveBeenCalledWith('cron.list', { includeDisabled: true });
    expect(result.content[0].text).toContain('2 个任务');
  });

  // info 测试用例 2: 空任务列表
  it('空任务列表返回提示', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ jobs: [] });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronList(testContext);

    expect(result.content[0].text).toContain('没有定时任务');
  });

  // info 测试用例 3: Gateway 不可用
  it('Gateway 不可用时返回错误', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue(null);

    const result = await executeCronList(testContext);

    expect(result.content[0].text).toContain('Gateway 管理器不可用');
  });

  // info 测试用例 4: rpc 失败返回错误
  it('rpc 失败返回错误', async () => {
    const mockRpc = jest.fn().mockRejectedValue(new Error('超时'));
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronList(testContext);

    expect(result.content[0].text).toContain('列出任务失败');
    expect(result.content[0].text).toContain('超时');
  });
});

// info ============ cron_delete 工具测试 ============

describe('CherryAutonomyTools: executeCronDelete', () => {
  // info 测试用例 1: 删除任务成功
  it('调用 Gateway rpc cron.remove 删除任务', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ ok: true });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronDelete(testContext, { id: 'job-1' });

    expect(mockRpc).toHaveBeenCalledWith('cron.remove', { id: 'job-1' });
    expect(result.content[0].text).toContain('已删除');
  });

  // info 测试用例 2: 缺少 id
  it('缺少 id 返回错误', async () => {
    const result = await executeCronDelete(testContext, { id: '' });

    expect(result.content[0].text).toContain("'id' 参数不能为空");
  });

  // info 测试用例 3: Gateway 不可用
  it('Gateway 不可用时返回错误', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue(null);

    const result = await executeCronDelete(testContext, { id: 'job-1' });

    expect(result.content[0].text).toContain('Gateway 管理器不可用');
  });

  // info 测试用例 4: rpc 失败返回错误
  it('rpc 失败返回错误', async () => {
    const mockRpc = jest.fn().mockRejectedValue(new Error('任务不存在'));
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronDelete(testContext, { id: 'job-1' });

    expect(result.content[0].text).toContain('删除任务失败');
    expect(result.content[0].text).toContain('任务不存在');
  });
});

// info ============ cron_trigger 工具测试 ============

describe('CherryAutonomyTools: executeCronTrigger', () => {
  // info 测试用例 1: 触发任务成功
  it('调用 Gateway rpc cron.run 触发任务', async () => {
    const mockRpc = jest.fn().mockResolvedValue({ id: 'job-1', status: 'running' });
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronTrigger(testContext, { id: 'job-1' });

    expect(mockRpc).toHaveBeenCalledWith('cron.run', { id: 'job-1', mode: 'force' });
    expect(result.content[0].text).toContain('已触发');
  });

  // info 测试用例 2: 缺少 id
  it('缺少 id 返回错误', async () => {
    const result = await executeCronTrigger(testContext, { id: '' });

    expect(result.content[0].text).toContain("'id' 参数不能为空");
  });

  // info 测试用例 3: Gateway 不可用
  it('Gateway 不可用时返回错误', async () => {
    (getGatewayManager as jest.Mock).mockReturnValue(null);

    const result = await executeCronTrigger(testContext, { id: 'job-1' });

    expect(result.content[0].text).toContain('Gateway 管理器不可用');
  });

  // info 测试用例 4: rpc 失败返回错误
  it('rpc 失败返回错误', async () => {
    const mockRpc = jest.fn().mockRejectedValue(new Error('任务不存在'));
    (getGatewayManager as jest.Mock).mockReturnValue({ rpc: mockRpc });

    const result = await executeCronTrigger(testContext, { id: 'job-1' });

    expect(result.content[0].text).toContain('触发任务失败');
    expect(result.content[0].text).toContain('任务不存在');
  });
});

// info ============ notify 工具测试 ============

describe('CherryAutonomyTools: executeNotify', () => {
  // info 测试用例 1: 发送 info 级别通知
  it('发送 info 级别通知,调用 IPC 广播', async () => {
    const result = await executeNotify(testContext, { message: '任务完成' });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      null,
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
    const result = await executeNotify(testContext, {
      message: '警告消息',
      level: 'warn',
    });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      null,
      'agent:notification',
      expect.objectContaining({ level: 'warn' }),
    );
    expect(result.content[0].text).toContain('level=warn');
  });

  // info 测试用例 3: 发送 error 级别通知
  it('发送 error 级别通知', async () => {
    await executeNotify(testContext, {
      message: '错误发生',
      level: 'error',
    });

    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      null,
      'agent:notification',
      expect.objectContaining({ level: 'error' }),
    );
  });

  // info 测试用例 4: 缺少 message 参数
  it('缺少 message 返回错误', async () => {
    const result = await executeNotify(testContext, { message: '' });

    expect(result.content[0].text).toContain("'message' 参数不能为空");
  });

  // info 测试用例 5: 空白 message 参数
  it('空白 message 参数返回错误', async () => {
    const result = await executeNotify(testContext, { message: '   ' });

    expect(result.content[0].text).toContain("'message' 参数不能为空");
  });
});

// info ============ config_get 工具测试 ============

describe('CherryAutonomyTools: executeConfigGet', () => {
  // info 测试用例 1: 读取存在的配置键
  it('读取存在的配置键返回值', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      name: 'TestAgent',
      configuration: { permissionMode: 'bypassPermissions', count: 42 },
    });

    const result = await executeConfigGet(testContext, { key: 'permissionMode' });

    expect(result.content[0].text).toContain('permissionMode');
    expect(result.content[0].text).toContain('bypassPermissions');
  });

  // info 测试用例 2: 读取不存在的配置键返回 undefined
  it('读取不存在的配置键返回 undefined', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });

    const result = await executeConfigGet(testContext, { key: 'nonExistent' });

    expect(result.content[0].text).toContain('undefined');
  });

  // info 测试用例 3: 缺少 key 参数
  it('缺少 key 返回错误', async () => {
    const result = await executeConfigGet(testContext, { key: '' });

    expect(result.content[0].text).toContain("'key' 参数不能为空");
  });

  // info 测试用例 4: Agent 不存在
  it('Agent 不存在返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue(undefined);

    const result = await executeConfigGet(testContext, { key: 'permissionMode' });

    expect(result.content[0].text).toContain('Agent 不存在');
  });
});

// info ============ config_set 工具测试 ============

describe('CherryAutonomyTools: executeConfigSet', () => {
  // info 测试用例 1: 写入字符串值
  it('写入字符串值到 configuration', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });

    const result = await executeConfigSet(testContext, {
      key: 'permissionMode',
      value: 'bypassPermissions',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      expect.objectContaining({
        configuration: expect.objectContaining({
          permissionMode: 'bypassPermissions',
        }),
      }),
    );
    expect(result.content[0].text).toContain('配置已更新');
  });

  // info 测试用例 2: JSON 值被解析后写入
  it('JSON 字符串被解析为对象后写入', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });

    await executeConfigSet(testContext, {
      key: 'limits',
      value: '{"maxSteps":10,"timeout":30}',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      expect.objectContaining({
        configuration: expect.objectContaining({
          limits: { maxSteps: 10, timeout: 30 },
        }),
      }),
    );
  });

  // info 测试用例 3: JSON 数字被解析后写入
  it('JSON 数字被解析为数字后写入', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });

    await executeConfigSet(testContext, {
      key: 'count',
      value: '42',
    });

    expect(agentDataService.updateAgent).toHaveBeenCalledWith(
      'test-agent-1',
      expect.objectContaining({
        configuration: expect.objectContaining({
          count: 42,
        }),
      }),
    );
  });

  // info 测试用例 4: 缺少 key
  it('缺少 key 返回错误', async () => {
    const result = await executeConfigSet(testContext, { key: '', value: 'test' });

    expect(result.content[0].text).toContain("'key' 参数不能为空");
  });

  // info 测试用例 5: Agent 不存在
  it('Agent 不存在返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue(undefined);

    const result = await executeConfigSet(testContext, {
      key: 'permissionMode',
      value: 'test',
    });

    expect(result.content[0].text).toContain('Agent 不存在');
  });

  // info 测试用例 6: updateAgent 抛出错误
  it('updateAgent 失败返回错误', async () => {
    (agentDataService.getAgent as jest.Mock).mockReturnValue({
      id: 'test-agent-1',
      configuration: {},
    });
    (agentDataService.updateAgent as jest.Mock).mockImplementation(() => {
      throw new Error('数据库错误');
    });

    const result = await executeConfigSet(testContext, {
      key: 'permissionMode',
      value: 'test',
    });

    expect(result.content[0].text).toContain('更新配置失败');
    expect(result.content[0].text).toContain('数据库错误');
  });
});

// info ============ 服务器创建测试 ============

describe('CherryAutonomyTools: createCherryAutonomyToolsServer', () => {
  it('创建 MCP Server 实例成功', async () => {
    const server = await createCherryAutonomyToolsServer(testContext);

    // info McpServer 实例应包含 server 内部对象和 tool 注册方法
    expect(server).toBeDefined();
    expect(server.server).toBeDefined();
    expect(typeof server.registerTool).toBe('function');
  });
});

// info ============ 常量和指导函数测试 ============

describe('CherryAutonomyTools: 常量和指导函数', () => {
  it('CHERRY_AUTONOMY_TOOL_NAMES 包含全部 7 个工具名', () => {
    expect(CHERRY_AUTONOMY_TOOL_NAMES).toEqual([
      'cron_create',
      'cron_list',
      'cron_delete',
      'cron_trigger',
      'notify',
      'config_get',
      'config_set',
    ]);
  });

  it('工具名常量值为字符串', () => {
    expect(CRON_CREATE_TOOL_NAME).toBe('cron_create');
    expect(CRON_LIST_TOOL_NAME).toBe('cron_list');
    expect(CRON_DELETE_TOOL_NAME).toBe('cron_delete');
    expect(CRON_TRIGGER_TOOL_NAME).toBe('cron_trigger');
    expect(NOTIFY_TOOL_NAME).toBe('notify');
    expect(CONFIG_GET_TOOL_NAME).toBe('config_get');
    expect(CONFIG_SET_TOOL_NAME).toBe('config_set');
  });

  it('buildCherryAutonomyToolsGuidance 返回包含工具名的指导段落', () => {
    const guidance = buildCherryAutonomyToolsGuidance();
    expect(guidance).toContain('cron_create');
    expect(guidance).toContain('cron_list');
    expect(guidance).toContain('cron_delete');
    expect(guidance).toContain('cron_trigger');
    expect(guidance).toContain('notify');
    expect(guidance).toContain('config_get');
    expect(guidance).toContain('config_set');
  });
});
