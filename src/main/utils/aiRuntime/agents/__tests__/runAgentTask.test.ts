/**
 * @jest-environment node
 */
// info runAgentTask 单元测试
// info 测试 Agent 任务运行逻辑：成功路径、心跳处理、失败路径、超时

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock startAgentSessionRun，完全控制返回结果
const mockStartAgentSessionRun = jest.fn();
jest.mock('../../agentSession/startAgentSessionRun', () => ({
  startAgentSessionRun: (...args: unknown[]) => mockStartAgentSessionRun(...args),
}));

import { runAgentTask, type AgentTaskInput, type JobContext } from '../runAgentTask';

// info 创建临时目录辅助函数
function mkdtempSync(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// info 构建作业上下文辅助函数
function buildCtx(input: Partial<AgentTaskInput> = {}): JobContext<AgentTaskInput> {
  return {
    jobId: 'test-job-1',
    attempt: 1,
    signal: new AbortController().signal,
    input: {
      agentId: 'agent-1',
      prompt: '测试提示词',
      timeoutMinutes: 5,
      workspacePath: '/workspace/test',
      ...input,
    },
  };
}

describe('runAgentTask', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStartAgentSessionRun.mockReset();
    tmpDir = mkdtempSync('yuan-runAgentTask-');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info AC-01: 成功执行任务时返回会话 ID 和结果
  it('成功执行任务时返回会话 ID 和结果', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [
        { role: 'user', content: '测试提示词' },
        { role: 'assistant', content: '这是助手回复' },
      ],
      durationMs: 1000,
    });

    const result = await runAgentTask(buildCtx());

    expect(result.sessionId).not.toBeNull();
    expect(result.result).toBe('这是助手回复');
    expect(mockStartAgentSessionRun).toHaveBeenCalledTimes(1);
    expect(mockStartAgentSessionRun).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        userMessage: '测试提示词',
        timeoutMs: 5 * 60_000,
      }),
    );
  });

  // info AC-02: 无助手消息时返回 Completed 标记
  it('无助手消息时返回 Completed 标记', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [{ role: 'user', content: '测试' }],
      durationMs: 500,
    });

    const result = await runAgentTask(buildCtx());

    expect(result.result).toBe('Completed');
  });

  // info AC-03: 无消息列表时返回 Completed 标记
  it('无消息列表时返回 Completed 标记', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: undefined,
      durationMs: 500,
    });

    const result = await runAgentTask(buildCtx());

    expect(result.result).toBe('Completed');
  });

  // info AC-04: 助手回复超过 200 字符时截断
  it('助手回复超过 200 字符时截断为 200 字符', async () => {
    const longText = 'A'.repeat(300);
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [{ role: 'assistant', content: longText }],
      durationMs: 500,
    });

    const result = await runAgentTask(buildCtx());

    expect(result.result).toHaveLength(200);
    expect(result.result).toBe('A'.repeat(200));
  });

  // info AC-05: 执行失败时抛出错误
  it('执行失败时抛出错误', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: false,
      error: '连接超时',
      durationMs: 3000,
    });

    await expect(runAgentTask(buildCtx())).rejects.toThrow('连接超时');
  });

  // info AC-06: startAgentSessionRun 抛出异常时重新抛出
  it('startAgentSessionRun 抛出异常时重新抛出', async () => {
    mockStartAgentSessionRun.mockRejectedValue(new Error('运行时崩溃'));

    await expect(runAgentTask(buildCtx())).rejects.toThrow('运行时崩溃');
  });

  // info AC-07: 心跳任务无 heartbeat.md 时跳过执行
  it('心跳任务无 heartbeat.md 时跳过执行', async () => {
    const ctx = buildCtx({
      prompt: '__heartbeat__',
      workspacePath: tmpDir,
    });

    const result = await runAgentTask(ctx);

    expect(result.sessionId).toBeNull();
    expect(result.result).toBe('Skipped (no file)');
    expect(mockStartAgentSessionRun).not.toHaveBeenCalled();
  });

  // info AC-08: 心跳任务有 heartbeat.md 时读取内容并构建提示词
  it('心跳任务有 heartbeat.md 时读取内容并构建提示词', async () => {
    // info 创建 heartbeat.md 文件
    const heartbeatContent = '- 检查邮件\n- 汇总日报';
    fs.writeFileSync(
      path.join(tmpDir, 'heartbeat.md'),
      heartbeatContent,
      'utf-8',
    );

    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [{ role: 'assistant', content: '心跳检查完成' }],
      durationMs: 1000,
    });

    const ctx = buildCtx({
      prompt: '__heartbeat__',
      workspacePath: tmpDir,
    });

    const result = await runAgentTask(ctx);

    expect(result.sessionId).not.toBeNull();
    expect(result.result).toBe('心跳检查完成');

    // info 验证传入的 userMessage 包含心跳内容
    const callArg = mockStartAgentSessionRun.mock.calls[0][0] as {
      userMessage: string;
    };
    expect(callArg.userMessage).toContain('[Heartbeat]');
    expect(callArg.userMessage).toContain(heartbeatContent);
  });

  // info AC-09: 心跳文件为空时跳过执行
  it('心跳文件为空时跳过执行', async () => {
    fs.writeFileSync(path.join(tmpDir, 'heartbeat.md'), '', 'utf-8');

    const ctx = buildCtx({
      prompt: '__heartbeat__',
      workspacePath: tmpDir,
    });

    const result = await runAgentTask(ctx);

    expect(result.sessionId).toBeNull();
    expect(result.result).toBe('Skipped (no file)');
  });

  // info AC-10: 传递 modelId 给 startAgentSessionRun
  it('传递 modelId 给 startAgentSessionRun', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [],
      durationMs: 500,
    });

    await runAgentTask(buildCtx({ modelId: 'gpt-4' }));

    expect(mockStartAgentSessionRun).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'gpt-4',
      }),
    );
  });

  // info AC-11: timeoutMinutes 为 0 时不设置超时
  it('timeoutMinutes 为 0 时仍调用 startAgentSessionRun', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [],
      durationMs: 500,
    });

    await runAgentTask(buildCtx({ timeoutMinutes: 0 }));

    expect(mockStartAgentSessionRun).toHaveBeenCalledWith(
      expect.objectContaining({
        timeoutMs: 0,
      }),
    );
  });

  // info AC-12: abort signal 已触发时仍尝试执行（由 startAgentSessionRun 处理）
  it('传入已触发的 abort signal 时由 startAgentSessionRun 处理', async () => {
    const controller = new AbortController();
    controller.abort();

    mockStartAgentSessionRun.mockResolvedValue({
      success: false,
      error: '操作已被中止（abort signal 已触发）',
      durationMs: 0,
    });

    const ctx: JobContext<AgentTaskInput> = {
      jobId: 'test-job-abort',
      attempt: 1,
      signal: controller.signal,
      input: {
        agentId: 'agent-1',
        prompt: '测试',
        timeoutMinutes: 5,
        workspacePath: '/workspace/test',
      },
    };

    await expect(runAgentTask(ctx)).rejects.toThrow('操作已被中止');
  });

  // info AC-13: 相同 agentId + workspacePath 生成确定性 sessionId
  it('相同 agentId + workspacePath 生成确定性 sessionId', async () => {
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [],
      durationMs: 500,
    });

    const ctx1 = buildCtx({ agentId: 'agent-x', workspacePath: '/ws/a' });
    const result1 = await runAgentTask(ctx1);

    // info 重新执行相同参数
    mockStartAgentSessionRun.mockResolvedValue({
      success: true,
      messages: [],
      durationMs: 500,
    });
    const ctx2 = buildCtx({ agentId: 'agent-x', workspacePath: '/ws/a' });
    const result2 = await runAgentTask(ctx2);

    expect(result1.sessionId).toBe(result2.sessionId);
  });
});
