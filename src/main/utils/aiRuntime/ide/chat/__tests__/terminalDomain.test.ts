/**
 * 终端域轮次行为测试：提示词迁移、上下文块、快照截断、工具注册与执行。
 *
 * 终端会话服务以替身注入（动态导入路径与生产一致），工具执行不触达真实 pty。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 终端会话替身状态（用例按需改写） */
const mockSessions: Array<{ id: string; cwd: string; alive: boolean }> = [];

/** 终端会话服务替身 */
const mockTerminalService = {
  listTerminalSessions: jest.fn(() => mockSessions),
  writeTerminalLine: jest.fn(() => true),
  getTerminalBuffer: jest.fn(() => ({ content: 'mock-output' })),
};

jest.mock('../../terminal/terminalSessionService', () => mockTerminalService);
/** 定时器替身：命令写入后的稳定等待不参与用例时长 */
jest.mock('node:timers/promises', () => ({ setTimeout: jest.fn(() => Promise.resolve()) }));
import {
  applyTerminalDomainToolGating,
  applyThreadTerminalCliModeGating,
  buildTerminalDomainTurn,
  buildTerminalContextBlock,
  isTerminalSnapshotOnlyContext,
  resolveTerminalDomainInput,
  resolveTerminalDomainTurn,
  setThreadTerminalCliMode,
  shouldRegisterTerminalTools,
  shouldStripCliModeIdeTools,
  TERMINAL_SNAPSHOT_CONTEXT_LIMIT,
} from '../terminalDomain';
import {
  buildTerminalDomainToolSet,
} from '../terminal/terminalDomainTools';

/** 取工具执行器（缺失即失败） */
function getExecute(set: Record<string, unknown>, name: string) {
  /** 工具条目 */
  const entry = set[name] as { execute: (input: unknown) => Promise<unknown> } | undefined;
  expect(entry).toBeDefined();
  return entry as { execute: (input: unknown) => Promise<unknown> };
}

/** 解析上下文块内 JSON */
function parseContextBlock(block: string): Record<string, string> {
  /** JSON 正文 */
  const body = block.slice(block.indexOf('\n') + 1, block.lastIndexOf('\n'));
  return JSON.parse(body) as Record<string, string>;
}

beforeEach(() => {
  mockSessions.length = 0;
  mockSessions.push({ id: 's-1', cwd: 'd:/repo', alive: true });
  mockTerminalService.listTerminalSessions.mockClear();
  mockTerminalService.writeTerminalLine.mockClear();
  mockTerminalService.getTerminalBuffer.mockClear();
});

describe('终端域提示词', () => {
  it.each([
    [
      'resident',
      'You are Terminal Assistant, an AI assistant integrated into the terminal',
      '<command_safety>',
      'Orchestrator',
    ],
    ['claude', '**Claude mode**', 'Claude Code Orchestrator', 'OpenCode Orchestrator'],
    ['opencode', '**OpenCode mode**', 'OpenCode Orchestrator', 'Claude Code Orchestrator'],
  ] as const)('%s 模式返回对应提示词', (mode, expected, second, absent) => {
    /** 提示词片段 */
    const fragment = buildTerminalDomainTurn({ mode }).systemPromptFragment;
    expect(fragment).toContain(expected);
    expect(fragment).toContain(second);
    expect(fragment).not.toContain(absent);
  });
});

describe('终端域上下文块', () => {
  it('无 cwd/title/snapshot 时仅保留模式，缺省字段跳过', () => {
    /** 空上下文块 */
    const block = buildTerminalContextBlock({ mode: 'resident' });
    expect(block.startsWith('<terminal-context mode="resident">')).toBe(true);
    expect(parseContextBlock(block)).toEqual({});
    expect(
      parseContextBlock(buildTerminalContextBlock({ mode: 'resident', terminalTitle: 'shell' })),
    ).toEqual({ terminalTitle: 'shell' });
  });

  it('cwd / terminalTitle / terminalSnapshot 全量注入', () => {
    /** 上下文块 */
    const block = buildTerminalContextBlock({
      mode: 'claude',
      cwd: 'd:/repo',
      terminalTitle: 'build',
      terminalSnapshot: 'npm test',
    });
    expect(block.startsWith('<terminal-context mode="claude">')).toBe(true);
    expect(parseContextBlock(block)).toEqual({
      cwd: 'd:/repo',
      terminalTitle: 'build',
      terminalSnapshot: 'npm test',
    });
    expect(isTerminalSnapshotOnlyContext({ mode: 'claude', quickActions: ['a'] })).toBe(false);
    expect(isTerminalSnapshotOnlyContext({ mode: 'claude', cwd: 'd:/repo', terminalTitle: 'build', sessionKey: 's-1' })).toBe(true);
  });
  it('超长快照按上限截断并标注', () => {
    /** 超长快照 */
    const snapshot = 'a'.repeat(TERMINAL_SNAPSHOT_CONTEXT_LIMIT + 1_000);
    /** 解析后的快照文本 */
    const injected = parseContextBlock(
      buildTerminalContextBlock({ mode: 'resident', terminalSnapshot: snapshot }),
    ).terminalSnapshot;
    expect(injected.startsWith('a'.repeat(TERMINAL_SNAPSHOT_CONTEXT_LIMIT))).toBe(true);
    expect(injected.endsWith('…（终端快照已截断）')).toBe(true);
  });
});
describe('终端域判定', () => {
  it('非 terminal 特性返回 null', () => {
    expect(resolveTerminalDomainInput({})).toBeNull();
    expect(resolveTerminalDomainInput({ featureType: 'app' })).toBeNull();
    expect(resolveTerminalDomainInput({ featureType: 'browser', featureContext: {} })).toBeNull();
  });
  it('featureType=terminal 缺省 resident；mode 生效并透传快照与寻址字段', () => {
    expect(resolveTerminalDomainInput({ featureType: 'terminal' })).toEqual({ mode: 'resident' });
    /** 信封无 cwd 时使用调用方 cwd 兜底 */
    expect(resolveTerminalDomainInput({ featureType: 'terminal', cwd: 'd:/repo' })).toEqual({ mode: 'resident', cwd: 'd:/repo' });
    expect(
      resolveTerminalDomainInput({
        featureType: 'app',
        featureContext: {
          mode: 'claude',
          terminalSnapshot: 'tail',
          cwd: 'd:/term',
          terminalTitle: 'build',
          sessionKey: 's-1',
        },
        cwd: 'd:/repo',
      }),
    ).toEqual({
      mode: 'claude',
      terminalSnapshot: 'tail',
      cwd: 'd:/term',
      terminalTitle: 'build',
      sessionKey: 's-1',
    });
  });
});
describe('终端域门控（提示词与工具同源）', () => {
  it('模式门控：只读模式不解析，非 terminal 特性不解析', () => {
    /** 会话模式与期望门控结果 */
    const modes = [['plan', false], ['ask', false], ['debug', false], ['agent', true], ['team', true]] as const;
    for (const [mode, expected] of modes) {
      expect(shouldRegisterTerminalTools(mode)).toBe(expected);
      expect(resolveTerminalDomainTurn({ featureType: 'terminal', composerMode: mode }) !== null).toBe(expected);
    }
    expect(resolveTerminalDomainTurn({ featureType: 'terminal' })).not.toBeNull();
    expect(resolveTerminalDomainTurn({ featureType: 'app', composerMode: 'agent' })).toBeNull();
  });
});
describe('终端域工具注册', () => {
  it.each([
    ['resident', ['readTerminalOutput', 'writeCommand']],
    ['claude', ['checkCliInstalled', 'installCli', 'readTerminalOutput', 'writeCommand']],
    ['opencode', ['checkCliInstalled', 'installCli', 'readTerminalOutput', 'writeCommand']],
  ] as const)('%s 模式构建对应工具清单', (mode, names) => {
    expect(Object.keys(buildTerminalDomainToolSet({ mode })).sort()).toEqual([...names].sort());
  });
  it('readTerminalOutput 读取轮次快照', async () => {
    /** 带快照工具集 */
    const set = buildTerminalDomainToolSet({ mode: 'resident', terminalSnapshot: 'snapshot-text' });
    await expect(getExecute(set, 'readTerminalOutput').execute({})).resolves.toBe('snapshot-text');
  });
  it('writeCommand：空命令回车、破坏性命令拒绝、sessionKey/cwd 选会话', async () => {
    /** 工具集 */
    const set = buildTerminalDomainToolSet({ mode: 'claude' });
    await expect(getExecute(set, 'writeCommand').execute({ command: '' })).resolves.toBe('mock-output');
    expect(mockTerminalService.writeTerminalLine).toHaveBeenCalledWith('s-1', '');
    mockTerminalService.writeTerminalLine.mockClear();
    /** 破坏性命令结果 */
    const blocked = await getExecute(set, 'writeCommand').execute({ command: 'rm -rf /' });
    expect(String(blocked)).toContain('安全策略阻止');
    expect(mockTerminalService.writeTerminalLine).not.toHaveBeenCalled();
    mockSessions.push({ id: 's-2', cwd: 'd:/other', alive: true }, { id: 's-dead', cwd: 'd:/repo', alive: false });
    /** 同 cwd 会话（s-1）更早、异 cwd 会话（s-2）更晚：命中较早的同 cwd 会话，区分「最近存活」分支；Windows 下额外覆盖反斜杠归一化 */
    const sameCwd = process.platform === 'win32' ? 'D:\\repo' : 'd:/repo';
    const scoped = buildTerminalDomainToolSet({ mode: 'resident', cwd: sameCwd });
    await getExecute(scoped, 'writeCommand').execute({ command: 'pnpm test' });
    expect(mockTerminalService.writeTerminalLine).toHaveBeenCalledWith('s-1', 'pnpm test');
    mockTerminalService.writeTerminalLine.mockClear();
    /** sessionKey 精确命中：cwd 不匹配也优先 */
    const byKey = buildTerminalDomainToolSet({ mode: 'resident', cwd: 'd:/other', sessionKey: 's-1' });
    await getExecute(byKey, 'writeCommand').execute({ command: 'pnpm test' });
    expect(mockTerminalService.writeTerminalLine).toHaveBeenCalledWith('s-1', 'pnpm test');
    mockTerminalService.writeTerminalLine.mockClear();
    /** sessionKey 命中已退出会话：回退 cwd 启发式（同 cwd 存活的 s-1） */
    const deadKey = buildTerminalDomainToolSet({ mode: 'resident', cwd: 'd:/repo', sessionKey: 's-dead' });
    await getExecute(deadKey, 'writeCommand').execute({ command: 'pnpm test' });
    expect(mockTerminalService.writeTerminalLine).toHaveBeenCalledWith('s-1', 'pnpm test');
    mockTerminalService.writeTerminalLine.mockClear();
    /** 缺失 sessionKey 与 cwd：回落最近存活会话（s-2 晚于 s-1） */
    const fallback = buildTerminalDomainToolSet({ mode: 'resident' });
    await getExecute(fallback, 'writeCommand').execute({ command: 'pnpm test' });
    expect(mockTerminalService.writeTerminalLine).toHaveBeenCalledWith('s-2', 'pnpm test');
  });
});

describe('渲染层终端桥（平台窗口）', () => {
  it('readTerminalOutput 优先返回渲染层最新输出', async () => {
    /** 渲染层读到的最新缓冲 */
    const readOutput = jest.fn(async () => 'LIVE-OUTPUT');
    /** 带桥工具集 */
    const set = buildTerminalDomainToolSet(
      { mode: 'resident', terminalSnapshot: 'STALE-SNAPSHOT' },
      { readOutput },
    );
    await expect(getExecute(set, 'readTerminalOutput').execute({})).resolves.toBe('LIVE-OUTPUT');
    expect(readOutput).toHaveBeenCalledTimes(1);
  });

  it('readTerminalOutput 桥失败时回落轮次快照', async () => {
    /** 失败桥 */
    const readOutput = jest.fn(async () => {
      throw new Error('bridge-down');
    });
    /** 工具集 */
    const set = buildTerminalDomainToolSet(
      { mode: 'resident', terminalSnapshot: 'FALLBACK-SNAPSHOT' },
      { readOutput },
    );
    await expect(getExecute(set, 'readTerminalOutput').execute({})).resolves.toBe(
      'FALLBACK-SNAPSHOT',
    );
  });

  it('writeCommand 走渲染层桥且不触达 pty 会话池', async () => {
    /** 渲染层写入 */
    const writeCommand = jest.fn(async () => 'RENDERER-OUTPUT');
    /** 工具集 */
    const set = buildTerminalDomainToolSet(
      { mode: 'resident', sessionKey: 'pane-1' },
      { writeCommand },
    );
    await expect(getExecute(set, 'writeCommand').execute({ command: 'echo hi' })).resolves.toBe(
      'RENDERER-OUTPUT',
    );
    expect(writeCommand).toHaveBeenCalledWith('echo hi');
    expect(mockTerminalService.writeTerminalLine).not.toHaveBeenCalled();
  });

  it('writeCommand 渲染层桥仍受破坏性命令拦截', async () => {
    /** 渲染层写入 */
    const writeCommand = jest.fn(async () => 'should-not-run');
    /** 工具集 */
    const set = buildTerminalDomainToolSet({ mode: 'resident' }, { writeCommand });
    /** 拦截结果 */
    const blocked = await getExecute(set, 'writeCommand').execute({ command: 'rm -rf /' });
    expect(String(blocked)).toContain('安全策略阻止');
    expect(writeCommand).not.toHaveBeenCalled();
  });

  it('writeCommand 桥异常返回错误文案（不回落其他终端）', async () => {
    /** 失败桥 */
    const writeCommand = jest.fn(async () => {
      throw new Error('renderer-timeout');
    });
    /** 工具集 */
    const set = buildTerminalDomainToolSet({ mode: 'resident' }, { writeCommand });
    /** 执行结果 */
    const result = await getExecute(set, 'writeCommand').execute({ command: 'echo hi' });
    expect(String(result)).toContain('renderer-timeout');
    expect(mockTerminalService.writeTerminalLine).not.toHaveBeenCalled();
  });
});

describe('非 resident 模式工具面收敛（独立期望键集）', () => {
  /** 独立期望剥离键（手写，不复用实现清单；实现漏键即用例失败） */
  const EXPECTED_STRIPPED =
    'bash run_command terminal read read_file write write_file edit edit_file list_dir glob grep ast_grep view_image TaskCreate TaskList TaskGet TaskOutput TaskStop wait_agent close_agent resume_agent send_input workpool'.split(' ');

  it('claude/opencode 剥离基础与派发族，仅保留终端域工具', () => {
    for (const mode of ['claude', 'opencode'] as const) {
      /** 独立构造的工具面（含终端域工具，模拟真实并集） */
      const face: Record<string, unknown> = Object.fromEntries(EXPECTED_STRIPPED.map((key) => [key, {}]));
      face.readTerminalOutput = {};
      applyTerminalDomainToolGating(face, { mode });
      expect(Object.keys(face)).toEqual(['readTerminalOutput']);
      expect(shouldStripCliModeIdeTools({ mode })).toBe(true);
    }
  });

  it('resident 保留全部工具；线程登记后重建工具面同样被剥离', () => {
    /** resident 工具面 */
    const residentFace: Record<string, unknown> = Object.fromEntries(EXPECTED_STRIPPED.map((key) => [key, {}]));
    applyTerminalDomainToolGating(residentFace, { mode: 'resident' });
    expect(Object.keys(residentFace).length).toBe(EXPECTED_STRIPPED.length);
    setThreadTerminalCliMode('thread-cli', true);
    /** 重建工具面（门恢复/子代理旁路） */
    const rebuilt: Record<string, unknown> = Object.fromEntries(EXPECTED_STRIPPED.map((key) => [key, {}]));
    applyThreadTerminalCliModeGating(rebuilt, 'thread-cli');
    expect(Object.keys(rebuilt)).toEqual([]);
    setThreadTerminalCliMode('thread-cli', false);
  });
});

describe('退役隔离', () => {
  it('终端域模块不 import 旧 agents 目录', () => {
    /** 待核对文件（相对 ide/chat） */
    const files = ['terminalDomain.ts', 'terminal/terminalDomainTools.ts', 'terminal/prompts/resident.ts', 'terminal/prompts/claude.ts', 'terminal/prompts/opencode.ts'];
    for (const file of files) {
      expect(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')).not.toMatch(
        /from\s+['"][^'"]*agents\//,
      );
    }
  });
});
