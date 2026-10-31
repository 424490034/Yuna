// info ideNativeTools 单测：IDE 五件套 IDE 包装（白名单/审批门/快照/触碰/结果转文本）
// info IdeToolWorkerClient 经 options.client 注入 mock，不拉起真实进程

import path from 'node:path';
import os from 'node:os';

import type { IdeToolCallInput } from '../../../../ai/tools/ide/clientTypes';
import type { IdeToolWorkerClient } from '../../../../ai/tools/ide/IdeToolWorkerClient';
import { getRequestContextValue } from '../../../core/requestContext';
import * as catalogToolDescModule from '../../../core/tools/builtins/catalogToolDesc';
import * as forgeInvalidationModule from '../ideForgeCacheInvalidationCore';
import * as forgeCacheModule from '../ideForgeCacheCore';
import * as issuePrModule from '../ideIssuePrUrlCore';
import { IdeUrlRouter } from '../ideUrlRouterCore';
import { IdeLocalUrlHandler } from '../ideLocalUrlCore';
import {
  buildIdeNativeToolEntries,
  clearIdeNativeDescribeCache,
  isIdeNativeToolMode,
  resolveOmpTierModelName,
  unwrapHashlineDisplayPath,
} from '../ideNativeTools';

// info 全量并发跑时 IDE 五件套构建冷启动可能超 jest 默认 5s，放宽到 30s 防超时连锁失败
jest.setTimeout(30000);

/** 构造 mock IDE worker 客户端（记录调用并返回预设结果） */
function createMockClient(result: unknown): IdeToolWorkerClient & { calls: IdeToolCallInput[] } {
  const calls: IdeToolCallInput[] = [];
  return {
    calls,
    call: jest.fn(async (input: IdeToolCallInput) => {
      calls.push(input);
      return result;
    }),
  } as unknown as IdeToolWorkerClient & { calls: IdeToolCallInput[] };
}

/** 基础构建选项（注入 mock client 与采集器） */
function buildOptions(overrides?: Record<string, unknown>) {
  const touches: string[] = [];
  const options = {
    workspaceRoot: os.tmpdir(),
    threadId: 'thread-1',
    waitApproval: jest.fn(async () => true),
    emitApproval: jest.fn(),
    resolveGate: jest.fn(() => ({ action: 'pass' as const })),
    onFileTouch: (relPath: string) => touches.push(relPath),
    ...overrides,
  };
  return { options, touches };
}

describe('ideNativeTools', () => {
  it('构建五件套工具（IDE 原名）且描述含工作区提示', async () => {
    const { options } = buildOptions();
    const entries = await buildIdeNativeToolEntries(options);
    expect(Object.keys(entries).sort()).toEqual(['ast_grep', 'bash', 'debug', 'edit', 'glob', 'grep', 'read', 'think', 'write']);
    expect(String(entries.read.description)).toContain('Workspace root:');
  });

  /** 分层灰度：ast_grep 条目显式声明 discoverable 档位（装配侧 declaredModes 数据源） */
  it('ast_grep 条目声明 discoverable 档位；其余工具不声明', async () => {
    const { options } = buildOptions();
    const entries = await buildIdeNativeToolEntries(options);
    expect(entries.ast_grep.loadMode).toBe('discoverable');
    expect(entries.read.loadMode).toBeUndefined();
    expect(entries.debug.loadMode).toBeUndefined();
  });

  it('isIdeNativeToolMode 依据模式开关返回布尔值', () => {
    expect(typeof isIdeNativeToolMode()).toBe('boolean');
  });

  it('unwrapHashlineDisplayPath：剥 read 展示前缀还原内层 URL（防绕过分流）', () => {
    expect(unwrapHashlineDisplayPath('[local://x.md#ABCD]')).toBe('local://x.md');
    expect(unwrapHashlineDisplayPath('  [skill://demo/SKILL.md#deadbeef]\n')).toBe('skill://demo/SKILL.md');
    // info 已是裸 URL / 普通路径原样返回（不误剥）
    expect(unwrapHashlineDisplayPath('local://x.md')).toBe('local://x.md');
    expect(unwrapHashlineDisplayPath('src/index.ts')).toBe('src/index.ts');
    expect(unwrapHashlineDisplayPath('[notes#draft]')).toBe('[notes#draft]');
  });

  it('read 执行：透传参数并携带 cwd/sessionKey，结果转文本', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '文件内容行' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'src/index.ts:1-10' });
    expect(output).toBe('文件内容行');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].tool).toBe('read');
    expect(mock.calls[0].cwd).toBe(options.workspaceRoot);
    expect(mock.calls[0].sessionKey).toBe('thread-1');
    expect(mock.calls[0].params).toEqual({ path: 'src/index.ts:1-10' });
  });

  it('read 白名单：工作区外绝对路径被拒绝且不进入 worker', async () => {
    const mock = createMockClient({ content: [] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'D:/elsewhere/secret.txt' });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('write 审批拒绝：返回错误且不进入 worker', async () => {
    const mock = createMockClient({ content: [] });
    const { options, touches } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '用户未批准' })),
      waitApproval: jest.fn(async () => false),
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.write.execute({ path: 'a.txt', content: 'hi' });
    expect(String(output)).toContain('error: 用户未批准');
    expect(mock.calls).toHaveLength(0);
    expect(touches).toHaveLength(0);
  });

  it('write 审批通过：进入 worker 且触发触碰登记', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok: created a.txt' }] });
    const { options, touches } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.write.execute({ path: path.join(os.tmpdir(), 'a.txt'), content: 'hi' });
    expect(output).toBe('ok: created a.txt');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].tool).toBe('write');
    expect(touches).toEqual(['a.txt']);
  });

  it('edit 参数原样透传（input patch 文本）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.edit.execute({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+新内容' });
    expect(mock.calls[0].tool).toBe('edit');
    expect(mock.calls[0].params).toEqual({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+新内容' });
  });

  it('构建时经 describe 刷新 edit 分档描述（IDE 原生机制）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] }) as unknown as IdeToolWorkerClient & {
      describe: jest.Mock;
    };
    mock.describe = jest.fn(async (tool: string) => ({
      description: `replace 分档描述:${tool}`,
      parameters: { type: 'object', properties: { input: { type: 'string' } } },
    }));
    const { options } = buildOptions({ client: mock, model: 'deepseek-chat' });
    const entries = await buildIdeNativeToolEntries(options);
    expect(mock.describe).toHaveBeenCalledWith('edit', 'deepseek-chat');
    expect(String(entries.edit.description)).toContain('replace 分档描述:edit');
    // info 其余四件为静态描述，不参与 describe
    expect(mock.describe).toHaveBeenCalledTimes(1);
  });

  it('describe 不可用时 fail-open：保留 catalog 静态描述构建成功', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    expect(Object.keys(entries).sort()).toEqual(['ast_grep', 'bash', 'debug', 'edit', 'glob', 'grep', 'read', 'think', 'write']);
    expect(String(entries.edit.description)).toContain('Workspace root:');
  });

  it('edit hashline input 工作区外路径被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: '[D:/elsewhere/secret.txt#AB12]\nPUT 1.=1:\n+篡改内容',
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('read file:// URI 工作区外路径被拦截（file:// 不属于内部资源放行）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'leak' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'file:///D:/elsewhere/secret.txt' });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('read file:// URI 工作区内路径放行且参数原样透传', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '内容' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const inside = path.join(os.tmpdir(), 'inside.txt').replace(/\\/g, '/');
    const output = await entries.read.execute({ path: `file:///${inside}` });
    expect(output).toBe('内容');
    expect(mock.calls[0].params).toEqual({ path: `file:///${inside}` });
  });

  it('resolveOmpTierModelName：条目 id 精确命中时取裸请求模型名', () => {
    const resolved = resolveOmpTierModelName('custom-gw-6iz4mw', (modelId) =>
      modelId === 'custom-gw-6iz4mw'
        ? { ok: true, config: { modelId: 'deepseek-v4-flash', accountId: 'custom-gw-6iz4mw' } }
        : { ok: false },
    );
    expect(resolved).toBe('deepseek-v4-flash');
  });

  it('resolveOmpTierModelName：裸模型名原样透传且解析失败回退原值', () => {
    const passthrough = resolveOmpTierModelName('deepseek-v4-flash', () => ({
      ok: true,
      config: { modelId: 'other-model', accountId: 'another-entry' },
    }));
    expect(passthrough).toBe('deepseek-v4-flash');
    expect(resolveOmpTierModelName('deepseek-v4-flash', () => ({ ok: false }))).toBe('deepseek-v4-flash');
  });

  it('resolveOmpTierModelName：缺省模型解析默认条目裸请求名', () => {
    const resolved = resolveOmpTierModelName(undefined, (modelId) =>
      modelId === undefined
        ? { ok: true, config: { modelId: 'deepseek-v4-flash', accountId: 'default-entry' } }
        : { ok: false },
    );
    expect(resolved).toBe('deepseek-v4-flash');
  });

  it('bash 审批门：走 run_command gate key，拒绝时不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'out' }] });
    const resolveGate = jest.fn(() => ({ action: 'ask' as const, reason: '未批准命令' }));
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate,
      waitApproval: jest.fn(async () => false),
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.bash.execute({ command: 'echo hi' });
    // info bash 命令正文须进入门（三档策略/命令内容规则生效）
    expect(resolveGate).toHaveBeenCalledWith(expect.anything(), 'run_command', { path: '', command: 'echo hi' });
    expect(String(output)).toContain('error: 未批准命令');
    expect(mock.calls).toHaveLength(0);
  });

  it('bash 审批通过：命令原样透传并携带 cwd/sessionKey', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'hi' }] });
    const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.bash.execute({ command: 'echo hi' });
    expect(output).toBe('hi');
    expect(mock.calls[0].tool).toBe('bash');
    expect(mock.calls[0].params).toEqual({ command: 'echo hi' });
    expect(mock.calls[0].cwd).toBe(options.workspaceRoot);
  });

  /** debug 执行类 action：两级判定（规则 ask → 等待审批；拒绝不进 worker），载荷含调试摘要 */
  it('debug 执行类 action 审批门：拒绝时不进入 worker，载荷含调试摘要', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'launched' }] });
    const waitApproval = jest.fn(async () => false);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '需批准' })),
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.debug.execute({ action: 'launch', program: 'app.py', adapter: 'debugpy' });
    expect(waitApproval).toHaveBeenCalledTimes(1);
    const waitArg = (waitApproval.mock.calls as unknown[][])[0]![0] as {
      toolName: string;
      command?: string;
    };
    expect(waitArg.toolName).toBe('debug');
    expect(waitArg.command).toContain('launch');
    expect(waitArg.command).toContain('app.py');
    expect(String(output)).toContain('error');
    expect(mock.calls).toHaveLength(0);
  });

  /** debug 执行类 action：「始终允许」规则放行（gate=pass 不弹审批，直接进 worker） */
  it('debug 执行类 action 规则放行：不弹审批直接执行', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'launched' }] });
    const waitApproval = jest.fn(async () => false);
    const resolveGate = jest.fn(() => ({ action: 'pass' as const }));
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate,
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.debug.execute({ action: 'launch', program: 'app.py' });
    expect(resolveGate).toHaveBeenCalledWith(
      expect.anything(),
      'debug',
      { command: 'launch' },
    );
    expect(waitApproval).not.toHaveBeenCalled();
    expect(output).toBe('launched');
    expect(mock.calls).toHaveLength(1);
  });

  /** debug 执行类 action：审批通过后透传 worker */
  it('debug 执行类 action 审批通过：透传 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'launched' }] });
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const })),
      waitApproval: jest.fn(async () => true),
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.debug.execute({ action: 'launch', program: 'app.py' });
    expect(output).toBe('launched');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].tool).toBe('debug');
  });

  /** debug 只读 action：免审批直通 worker */
  it('debug 只读 action 免审批直通', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'threads' }] });
    const waitApproval = jest.fn(async () => false);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.debug.execute({ action: 'threads' });
    expect(output).toBe('threads');
    expect(mock.calls).toHaveLength(1);
    expect(waitApproval).not.toHaveBeenCalled();
  });

  /** debug 无交互上下文（后台路径）：与写类同语义直接放行 */
  it('debug 无 interaction 时放行', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'launched' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.debug.execute({ action: 'launch', program: 'app.py' });
    expect(output).toBe('launched');
    expect(mock.calls).toHaveLength(1);
  });

  it('ast_grep 只读：工作区外 path 被拒绝且不进入 worker、不触发审批', async () => {
    const mock = createMockClient({ content: [] });
    const resolveGate = jest.fn(() => ({ action: 'pass' as const }));
    const { options } = buildOptions({ client: mock, resolveGate });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.ast_grep.execute({ pat: 'foo', path: 'D:/elsewhere' });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
    expect(resolveGate).not.toHaveBeenCalled();
  });

  it('ast_grep 只读：工作区内 path 透传并携带 cwd/sessionKey', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'match' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const inside = path.join(os.tmpdir(), 'a.ts').replace(/\\/g, '/');
    const output = await entries.ast_grep.execute({ pat: 'foo', path: inside });
    expect(output).toBe('match');
    expect(mock.calls[0].tool).toBe('ast_grep');
    expect(mock.calls[0].cwd).toBe(options.workspaceRoot);
  });

  it('tool.ide* 命中用户覆盖时替换描述（设置面板覆盖生效）', async () => {
    const spy = jest
      .spyOn(catalogToolDescModule, 'catalogPromptOverride')
      .mockImplementation((key: string) => (key === 'tool.ideRead' ? '自定义 read 描述' : null));
    try {
      const { options } = buildOptions();
      const entries = await buildIdeNativeToolEntries(options);
      expect(String(entries.read.description)).toContain('自定义 read 描述');
      expect(String(entries.edit.description)).not.toContain('自定义 read 描述');
    } finally {
      spy.mockRestore();
    }
  });

  it('tool.ide* 无覆盖时保留 describe 分档描述（不被静态默认覆盖）', async () => {
    const spy = jest
      .spyOn(catalogToolDescModule, 'catalogPromptOverride')
      .mockImplementation(() => null);
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] }) as unknown as IdeToolWorkerClient & {
        describe: jest.Mock;
      };
      mock.describe = jest.fn(async (tool: string) => ({
        description: `replace 分档描述:${tool}`,
        parameters: { type: 'object', properties: { input: { type: 'string' } } },
      }));
      const { options } = buildOptions({ client: mock, model: 'deepseek-chat' });
      const entries = await buildIdeNativeToolEntries(options);
      expect(String(entries.edit.description)).toContain('replace 分档描述:edit');
    } finally {
      spy.mockRestore();
    }
  });

  it('execute 期间注入 requestContext.modelId（IDE call 帧执行态分档挂点）', async () => {
    const ctxModels: Array<string | undefined> = [];
    const mock = createMockClient({ content: [{ type: 'text', text: '内容' }] });
    const callsCollector = mock.calls;
    mock.call = jest.fn(async (input: IdeToolCallInput) => {
      callsCollector.push(input);
      ctxModels.push(getRequestContextValue<string>('modelId'));
      return { content: [{ type: 'text', text: '内容' }] };
    });
    const { options } = buildOptions({ client: mock, model: 'deepseek-v4-flash' });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.read.execute({ path: 'a.txt' });
    expect(ctxModels).toEqual(['deepseek-v4-flash']);
  });
});

describe('describe 分档描述缓存', () => {
  beforeEach(() => {
    clearIdeNativeDescribeCache();
  });

  it('同模型二次构建复用缓存：不重复打 worker IPC 且描述保持一致', async () => {
    const mock = createMockClient({ content: [] }) as unknown as IdeToolWorkerClient & {
      describe: jest.Mock;
    };
    mock.describe = jest.fn(async (tool: string) => ({
      description: `缓存分档:${tool}`,
      parameters: { type: 'object', properties: { input: { type: 'string' } } },
    }));
    const { options } = buildOptions({ client: mock, model: 'cache-test-model-1' });
    const first = await buildIdeNativeToolEntries(options);
    const second = await buildIdeNativeToolEntries(options);
    expect(mock.describe).toHaveBeenCalledTimes(1);
    expect(String(first.edit.description)).toContain('缓存分档:edit');
    expect(String(second.edit.description)).toContain('缓存分档:edit');
  });

  it('模型变更后按新模型键重新刷新', async () => {
    const mock = createMockClient({ content: [] }) as unknown as IdeToolWorkerClient & {
      describe: jest.Mock;
    };
    mock.describe = jest.fn(async (tool: string, model?: string) => ({
      description: `分档:${model ?? 'default'}:${tool}`,
      parameters: { type: 'object' },
    }));
    const { options: optionsA } = buildOptions({ client: mock, model: 'cache-test-model-2a' });
    await buildIdeNativeToolEntries(optionsA);
    const { options: optionsB } = buildOptions({ client: mock, model: 'cache-test-model-2b' });
    const entriesB = await buildIdeNativeToolEntries(optionsB);
    expect(mock.describe).toHaveBeenCalledTimes(2);
    expect(String(entriesB.edit.description)).toContain('cache-test-model-2b');
  });

  it('describe 失败不落缓存：下一轮重试', async () => {
    const mock = createMockClient({ content: [] }) as unknown as IdeToolWorkerClient & {
      describe: jest.Mock;
    };
    mock.describe = jest.fn(async () => {
      throw new Error('worker down');
    });
    const { options } = buildOptions({ client: mock, model: 'cache-test-model-3' });
    // info 失败走 fail-open：构建成功且保留 catalog 静态描述
    const first = await buildIdeNativeToolEntries(options);
    expect(String(first.edit.description)).toContain('Workspace root:');
    await buildIdeNativeToolEntries(options);
    expect(mock.describe).toHaveBeenCalledTimes(2);
  });

  it('clearIdeNativeDescribeCache 后重新刷新', async () => {
    const mock = createMockClient({ content: [] }) as unknown as IdeToolWorkerClient & {
      describe: jest.Mock;
    };
    mock.describe = jest.fn(async () => ({
      description: '分档',
      parameters: { type: 'object', properties: {} },
    }));
    const { options } = buildOptions({ client: mock, model: 'cache-test-model-5' });
    await buildIdeNativeToolEntries(options);
    clearIdeNativeDescribeCache();
    await buildIdeNativeToolEntries(options);
    expect(mock.describe).toHaveBeenCalledTimes(2);
  });
});

describe('ideNativeTools bash forge 缓存失效接线', () => {
  it('bash 执行前调用 invalidateForgeCacheForBashCommand（命令串透传）', async () => {
    // info 打桩短路真实失效（避免测试触碰真实 forge 缓存库），仅断言接线调用
    const spy = jest
      .spyOn(forgeInvalidationModule, 'invalidateForgeCacheForBashCommand')
      .mockImplementation(() => undefined);
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'closed' }] });
      const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.bash.execute({ command: 'gh issue close 12' });
      expect(spy).toHaveBeenCalledWith('gh issue close 12');
    } finally {
      spy.mockRestore();
    }
  });

  it('bash 成功且含 git push 时按默认仓库失效 PR 行', async () => {
    const repoSpy = jest
      .spyOn(issuePrModule, 'resolveDefaultRepo')
      .mockResolvedValue('acme/app');
    const prSpy = jest
      .spyOn(forgeCacheModule, 'invalidateForgePullRequestsForRepo')
      .mockImplementation(() => undefined);
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'pushed' }] });
      const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.bash.execute({ command: 'git push origin main' });
      // info fire-and-forget 链：等一个宏任务让 then 回调落定
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(repoSpy).toHaveBeenCalledWith(options.workspaceRoot);
      expect(prSpy).toHaveBeenCalledWith('acme/app');
    } finally {
      repoSpy.mockRestore();
      prSpy.mockRestore();
    }
  });

  it('bash 失败时不触发 PR 失效', async () => {
    const repoSpy = jest
      .spyOn(issuePrModule, 'resolveDefaultRepo')
      .mockResolvedValue('acme/app');
    const prSpy = jest
      .spyOn(forgeCacheModule, 'invalidateForgePullRequestsForRepo')
      .mockImplementation(() => undefined);
    try {
      const mock = createMockClient({
        content: [{ type: 'text', text: 'rejected' }],
        isError: true,
      });
      const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.bash.execute({ command: 'git push origin main' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(repoSpy).not.toHaveBeenCalled();
      expect(prSpy).not.toHaveBeenCalled();
    } finally {
      repoSpy.mockRestore();
      prSpy.mockRestore();
    }
  });
});

describe('ideNativeTools read 图片 ?q= 分流接线', () => {
  it('read 普通图片路径剥 ?q= 后进 worker，结果附视觉问法指引', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '[image resource]' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'shot.png?q=图里有几个按钮' });
    expect(mock.calls[0].params).toEqual({ path: 'shot.png' });
    expect(String(output)).toContain('shot.png?q=<question>');
  });

  it('read 非图片路径剥 ?q= 但不附指引', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '正文' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'notes.txt?q=whatever' });
    expect(mock.calls[0].params).toEqual({ path: 'notes.txt' });
    expect(String(output)).toBe('正文');
  });

  it('read 声明 imageQuestion 的 URL（local://）剥 ?q= 后进 URL 分流', async () => {
    const router = IdeUrlRouter.instance();
    router.register(new IdeLocalUrlHandler());
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'x' }] });
      const { options } = buildOptions({ client: mock });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.read.execute({ path: 'local://img/shot.png?q=what' });
      expect(mock.calls[0].params).toEqual({ path: 'local://img/shot.png' });
    } finally {
      IdeUrlRouter.resetForTests();
    }
  });
});
