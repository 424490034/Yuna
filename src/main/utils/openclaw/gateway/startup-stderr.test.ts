import {
  classifyGatewayStderrMessage,
  GatewayStartupTraceCollector,
  recordGatewayStartupStderrLine,
} from './startup-stderr';

describe('classifyGatewayStderrMessage', () => {
  // startup trace 行检测：匹配 /^startup trace:\s+(\S+)\s+(\d+)ms\s+total=(\d+)ms/，降为 info 级别
  it('将 startup trace 行降级为 info', () => {
    const result = classifyGatewayStderrMessage('startup trace: gateway 1500ms total=3000ms');
    expect(result.level).toBe('info');
    expect(result.normalized).toBe('startup trace: gateway 1500ms total=3000ms');
  });

  it('将空消息降级为 drop', () => {
    const result = classifyGatewayStderrMessage('');
    expect(result.level).toBe('drop');
    expect(result.normalized).toBe('');
  });

  it('将空白消息降级为 drop', () => {
    expect(classifyGatewayStderrMessage('  ').level).toBe('drop');
  });

  // 保留现有的 token_mismatch -> drop
  it('将 openclaw-control-ui token_mismatch 降级为 drop', () => {
    const result = classifyGatewayStderrMessage('openclaw-control-ui token_mismatch');
    expect(result.level).toBe('drop');
  });

  // 保留现有的 closed before connect + token mismatch -> drop
  it('将 closed before connect token mismatch 降级为 drop', () => {
    const result = classifyGatewayStderrMessage('closed before connect token mismatch');
    expect(result.level).toBe('drop');
  });

  // 保留现有的 [ws] closed before connect code=1005 -> debug
  it('将 [ws] closed before connect code=1005 降级为 debug', () => {
    const result = classifyGatewayStderrMessage('[ws] closed before connect code=1005');
    expect(result.level).toBe('debug');
  });

  // code=1006 仅在 ws_upgrade_started 阶段且 ua=n/a 时降为 debug（启动期探测断开）
  it('将 ws_upgrade_started 阶段 ua=n/a 的 code=1006 降级为 debug', () => {
    const result = classifyGatewayStderrMessage(
      '[ws] closed before connect code=1006 phase=ws_upgrade_started ua=n/a',
    );
    expect(result.level).toBe('debug');
  });

  // 其他 code=1006 可能是真实异常，保持 warn
  it('将其他 code=1006 保持为 warn', () => {
    const result = classifyGatewayStderrMessage('code=1006 ws_upgrade connection closed');
    expect(result.level).toBe('warn');
  });

  // 保留现有的 ExperimentalWarning -> debug
  it('将 ExperimentalWarning 降级为 debug', () => {
    const result = classifyGatewayStderrMessage('ExperimentalWarning: The fs.promises API is experimental');
    expect(result.level).toBe('debug');
  });

  // 保留现有的 DeprecationWarning -> debug
  it('将 DeprecationWarning 降级为 debug', () => {
    const result = classifyGatewayStderrMessage('DeprecationWarning: Some API is deprecated');
    expect(result.level).toBe('debug');
  });

  // 保留现有的 Debugger attached -> debug
  it('将 Debugger attached 消息降级为 debug', () => {
    const result = classifyGatewayStderrMessage('Debugger attached.');
    expect(result.level).toBe('debug');
  });

  // 保留现有的 NODE_OPTIONS 限制消息 -> debug
  it('将 NODE_OPTIONS 限制消息降级为 debug', () => {
    const result = classifyGatewayStderrMessage('node: --require is not allowed in NODE_OPTIONS');
    expect(result.level).toBe('debug');
  });

  // 保留现有的 security warning -> debug
  it('将 security warning 降级为 debug', () => {
    const result = classifyGatewayStderrMessage('security warning: dangerous config flags enabled');
    expect(result.level).toBe('debug');
  });

  // 其他未分类消息降级为 warn
  it('将未知消息降级为 warn', () => {
    const result = classifyGatewayStderrMessage('something unexpected happened');
    expect(result.level).toBe('warn');
    expect(result.normalized).toBe('something unexpected happened');
  });
});

describe('recordGatewayStartupStderrLine', () => {
  it('记录非空行到数组中', () => {
    const lines: string[] = [];
    recordGatewayStartupStderrLine(lines, '  error line  ');
    expect(lines).toEqual(['error line']);
  });

  it('跳过空行', () => {
    const lines: string[] = ['existing'];
    recordGatewayStartupStderrLine(lines, '');
    expect(lines).toEqual(['existing']);
  });

  it('限制最大行数为 120', () => {
    const lines: string[] = [];
    for (let i = 0; i < 150; i++) {
      recordGatewayStartupStderrLine(lines, `line ${i}`);
    }
    expect(lines.length).toBe(120);
    expect(lines[0]).toBe('line 30');
    expect(lines[lines.length - 1]).toBe('line 149');
  });
});

describe('GatewayStartupTraceCollector', () => {
  it('构造后初始状态正确', () => {
    const collector = new GatewayStartupTraceCollector();
    const summary = collector.getSummary();
    expect(summary.stageCount).toBe(0);
    expect(summary.lastStage).toBe('');
    expect(summary.totalMs).toBe(0);
    expect(summary.slowestStage).toBeNull();
  });

  it('使用自定义 maxTotalMs 构造', () => {
    const collector = new GatewayStartupTraceCollector({ maxTotalMs: 5000 });
    collector.recordStage('test', 3000);
    expect(collector.getSummary().stageCount).toBe(1);

    collector.recordStage('test2', 3000);
    expect(collector.getSummary().stageCount).toBe(1);
    expect(collector.getSummary().totalMs).toBe(3000);
  });

  it('recordStage 记录阶段', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('init', 1000);
    collector.recordStage('connect', 2000);
    const summary = collector.getSummary();
    expect(summary.stageCount).toBe(2);
    expect(summary.lastStage).toBe('connect');
    expect(summary.totalMs).toBe(3000);
  });

  it('超过 maxTotalMs 时拒绝记录', () => {
    const collector = new GatewayStartupTraceCollector({ maxTotalMs: 5000 });
    collector.recordStage('stage1', 3000);
    expect(collector.getSummary().stageCount).toBe(1);

    collector.recordStage('stage2', 3000);
    expect(collector.getSummary().stageCount).toBe(1);
    expect(collector.getSummary().totalMs).toBe(3000);
    expect(collector.getSummary().lastStage).toBe('stage1');
  });

  it('durationMs 为 0 时拒绝记录', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('stage1', 0);
    expect(collector.getSummary().stageCount).toBe(0);
  });

  it('durationMs 为负数时拒绝记录', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('stage1', -100);
    expect(collector.getSummary().stageCount).toBe(0);
  });

  it('getSummary 返回正确的 slowestStage', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('fast', 100);
    collector.recordStage('slow', 500);
    collector.recordStage('medium', 300);
    const summary = collector.getSummary();
    expect(summary.slowestStage).toEqual({ name: 'slow', durationMs: 500 });
  });

  it('仅有一个阶段时 slowestStage 正确', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('only', 1500);
    expect(collector.getSummary().slowestStage).toEqual({ name: 'only', durationMs: 1500 });
  });

  it('reset 清空所有状态', () => {
    const collector = new GatewayStartupTraceCollector();
    collector.recordStage('stage1', 1000);
    collector.recordStage('stage2', 2000);
    collector.reset();
    const summary = collector.getSummary();
    expect(summary.stageCount).toBe(0);
    expect(summary.lastStage).toBe('');
    expect(summary.totalMs).toBe(0);
    expect(summary.slowestStage).toBeNull();
  });
});