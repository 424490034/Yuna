// info ideNativeTools 单测：IDE 五件套 IDE 包装（白名单/审批门/快照/触碰/结果转文本）
// info IdeToolWorkerClient 经 options.client 注入 mock，不拉起真实进程

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import type { IdeToolCallInput } from '../../../../ai/tools/ide/clientTypes';
import type { IdeToolWorkerClient } from '../../../../ai/tools/ide/IdeToolWorkerClient';
import { getRequestContextValue } from '../../../core/requestContext';
import { takeToolRenderDetails } from '../../../../../../shared/ide/toolRenderDetailsChannel';
import * as catalogToolDescModule from '../../../core/tools/builtins/catalogToolDesc';
import { approvalKeyForFilePath } from '../../../core/tools/approvalTargets';
import * as forgeInvalidationModule from '../ideForgeCacheInvalidationCore';
import { IdeBuiltinDocsUrlHandler } from '../ideBuiltinDocsUrlCore';
import { IdeConflictUrlHandler } from '../ideConflictUrlCore';
import { readConflictsSelector } from '../ideConflictUriCore';
import { resetToolInventoryCache } from '../tools/toolInventoryCore';
import { IdeUrlRouter } from '../ideUrlRouterCore';
import { IdeLocalUrlHandler } from '../ideLocalUrlCore';
import { IdeHistoryUrlHandler } from '../ideHistoryUrlCore';
import {
  buildIdeNativeToolEntries,
  clearIdeNativeDescribeCache,
  resolveOmpTierModelName,
  translateReadRevPath,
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

/** 基础构建选项（注入 mock client 与采集器；缺省 client 亦为 mock，不拉起真实 worker 进程） */
function buildOptions(overrides?: Record<string, unknown>) {
  const touches: string[] = [];
  const options = {
    workspaceRoot: os.tmpdir(),
    threadId: 'thread-1',
    waitApproval: jest.fn(async () => true),
    emitApproval: jest.fn(),
    resolveGate: jest.fn(() => ({ action: 'pass' as const })),
    onFileTouch: (relPath: string) => touches.push(relPath),
    client: createMockClient({ content: [] }),
    ...overrides,
  };
  return { options, touches };
}

beforeEach(() => {
  resetToolInventoryCache();
});

describe('ideNativeTools', () => {
  it('构建五件套工具（IDE 原名）且描述含工作区提示', async () => {
    const { options } = buildOptions();
    const entries = await buildIdeNativeToolEntries(options);
    expect(Object.keys(entries).sort()).toEqual(['ast_edit', 'ast_grep', 'bash', 'debug', 'edit', 'eval', 'glob', 'grep', 'read', 'think', 'write']);
    expect(String(entries.read.description)).toContain('Workspace root:');
    expect(String(entries.edit.description)).toContain('Patch input is supported directly in input');
  });

  /** 分层灰度：档表登记工具在条目上显式声明 discoverable（装配侧 declaredModes 数据源） */
  it('仅 debug 条目声明 discoverable 档位；检索面与其余工具不声明', async () => {
    const { options } = buildOptions();
    const entries = await buildIdeNativeToolEntries(options);
    expect(entries.debug.loadMode).toBe('discoverable');
    // info ast_grep 已回迁 essential 顶层：不再声明 discoverable
    expect(entries.ast_grep.loadMode).toBeUndefined();
    expect(entries.read.loadMode).toBeUndefined();
    expect(entries.bash.loadMode).toBeUndefined();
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

  it('write 既有文件未读时拒绝，且不进入 worker', async () => {
    const target = path.join(os.tmpdir(), `write-unread-${Date.now()}.txt`);
    await fs.writeFile(target, 'old');
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok: overwritten' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      const output = await entries.write.execute({ path: target, content: 'new' });
      expect(String(output)).toContain('read_required');
      expect(mock.calls).toHaveLength(0);
    } finally {
      await fs.rm(target, { force: true });
    }
  });

  it('write 既有文件 read 后允许覆盖', async () => {
    const target = path.join(os.tmpdir(), `write-seen-${Date.now()}.txt`);
    await fs.writeFile(target, 'old');
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      await entries.read.execute({ path: target });
      const output = await entries.write.execute({ path: target, content: 'new' });
      expect(output).toBe('ok');
      expect(mock.calls.map((call) => call.tool)).toEqual(['read', 'write']);
    } finally {
      await fs.rm(target, { force: true });
    }
  });

  it('edit 读取后文件仅 mtime 变化时仍允许（内容新鲜度由 hashline 校验）', async () => {
    const target = path.join(os.tmpdir(), `edit-seen-${Date.now()}.txt`);
    await fs.writeFile(target, 'a\nb\n');
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      await entries.read.execute({ path: target });
      const now = new Date();
      await fs.utimes(target, now, new Date(now.getTime() + 5000));
      const output = await entries.edit.execute({
        input: `[${target}#AAAA]\nPUT 1.=1:\n+a`,
      });
      expect(output).toBe('ok');
      expect(mock.calls.map((call) => call.tool)).toEqual(['read', 'edit']);
    } finally {
      await fs.rm(target, { force: true });
    }
  });

  it('write 新文件不受 read-before-write 限制', async () => {
    const target = path.join(os.tmpdir(), `write-new-${Date.now()}.txt`);
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok: created' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      const output = await entries.write.execute({ path: target, content: 'new' });
      expect(output).toBe('ok: created');
      expect(mock.calls).toHaveLength(1);
    } finally {
      await fs.rm(target, { force: true });
    }
  });

  it('edit 参数原样透传（input patch 文本）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.edit.execute({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+新内容' });
    expect(mock.calls[0].tool).toBe('edit');
    expect(mock.calls[0].params).toEqual({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+新内容' });
  });

  it('edit 成功回执附真实 unified diff 围栏（渲染层展示修改卡数据源）', async () => {
    const realDiff = 'diff --git a/f.txt b/f.txt\n--- a/f.txt\n+++ b/f.txt\n@@ -1 +1 @@\n-old\n+new';
    const mock = createMockClient({
      content: [{ type: 'text', text: 'Updated f.txt (1 line, 3 chars)' }],
      details: { diff: realDiff },
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = String(
      await entries.edit.execute({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+new' }),
    );
    expect(output).toContain('Updated f.txt');
    expect(output).toContain('```yuna-edit-diff');
    expect(output).toContain(realDiff);
  });

  it('edit 回执无 details.diff 时原样返回（不附空围栏）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'Updated f.txt' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = String(
      await entries.edit.execute({ input: '[f.txt#A1B2]\nPUT 1.=1:\n+new' }),
    );
    expect(output).toBe('Updated f.txt');
  });

  it('edit 失败回执不附 diff 围栏', async () => {
    const mock = createMockClient({
      isError: true,
      content: [{ type: 'text', text: 'error: stale tag' }],
      details: { diff: 'diff --git a/f.txt b/f.txt\n+x' },
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = String(
      await entries.edit.execute({ input: '[f.txt#STALE]\nPUT 1.=1:\n+new' }),
    );
    expect(output).toContain('error: stale tag');
    expect(output).not.toContain('yuna-edit-diff');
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
    expect(Object.keys(entries).sort()).toEqual(['ast_edit', 'ast_grep', 'bash', 'debug', 'edit', 'eval', 'glob', 'grep', 'read', 'think', 'write']);
    expect(String(entries.edit.description)).toContain('Workspace root:');
  });

  it('edit unified diff 由默认 edit 原子应用并保留审批、快照与触碰链', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-patch-'));
    const target = path.join(workspace, 'target.txt');
    await fs.writeFile(target, 'before\nkeep\n');
    const mock = createMockClient({ content: [] });
    const resolveGate = jest.fn(() => ({ action: 'pass' as const }));
    const registerSnapshot = jest.fn(async () => ({ ok: true }));
    const { options, touches } = buildOptions({
      workspaceRoot: workspace,
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate,
      registerSnapshot,
    });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      const output = String(await entries.edit.execute({
        input: '--- a/target.txt\n+++ b/target.txt\n@@ -1,2 +1,2 @@\n-before\n+after\n keep\n',
      }));
      expect(output).toContain('Updated target.txt');
      expect(output).toContain('```yuna-edit-diff');
      expect(await fs.readFile(target, 'utf8')).toBe('after\nkeep\n');
      expect(mock.calls).toHaveLength(0);
      expect(resolveGate).toHaveBeenCalledWith(
        expect.objectContaining({ threadId: 'thread-1' }),
        'edit_file',
        expect.objectContaining({ path: 'target.txt' }),
      );
      expect(registerSnapshot).toHaveBeenCalledWith('thread-1', 'target.txt', workspace);
      expect(touches).toEqual(['target.txt']);
    } finally {
      await fs.rm(workspace, { recursive: true, force: true });
    }
  });

  it('edit Codex patch 成功落盘，上下文不匹配时不写半成品', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-codex-patch-'));
    const target = path.join(workspace, 'target.txt');
    await fs.writeFile(target, 'before\nkeep\n');
    const mock = createMockClient({ content: [] });
    const { options } = buildOptions({ workspaceRoot: workspace, client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    try {
      const applied = String(await entries.edit.execute({
        input: '```diff\n*** Begin Patch\n*** Update File: target.txt\n@@\n-before\n+after\n keep\n*** End Patch\n```',
      }));
      expect(applied).toContain('Updated target.txt');
      expect(await fs.readFile(target, 'utf8')).toBe('after\nkeep\n');
      const failed = String(await entries.edit.execute({
        input: '*** Begin Patch\n*** Update File: target.txt\n@@\n-missing\n+changed\n keep\n*** End Patch',
      }));
      expect(failed).toContain('匹配失败');
      expect(await fs.readFile(target, 'utf8')).toBe('after\nkeep\n');
      expect(mock.calls).toHaveLength(0);
    } finally {
      await fs.rm(workspace, { recursive: true, force: true });
    }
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

  it('edit sloppy input 工作区外路径被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: '@@:open D:/elsewhere/secret.txt\n@@:find\nold\n@@:rep\nnew',
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('edit 旧内联 sloppy input 工作区外路径被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: '*** Edit File: D:/elsewhere/secret.txt\\n*** Find\\nold\\n*** Replace\\nnew',
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('edit apply_patch input 工作区外路径被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: '*** Begin Patch\n*** Update File: D:/elsewhere/secret.txt\n@@\n-old\n+new\n*** End Patch',
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('edit apply_patch 引号绝对路径工作区外被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: '*** Begin Patch\n*** Update File: "D:/elsewhere/secret.txt"\n@@\n-old\n+new\n*** End Patch',
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('edit 多文件 apply_patch 第二路径越界同样被拦截且不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute({
      input: [
        '*** Begin Patch',
        '*** Update File: src/ok.ts',
        '*** Update File: D:/elsewhere/secret.txt',
        '@@',
        '-old',
        '+new',
        '*** End Patch',
      ].join('\n'),
    });
    expect(String(output)).toContain('error: path is outside the workspace');
    expect(mock.calls).toHaveLength(0);
  });

  it('edit sloppy input 相对路径进入审批门并携带相对路径', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'edited' }] });
    const resolveGate = jest.fn(() => ({ action: 'ask' as const, reason: '需确认' }));
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate,
      waitApproval: jest.fn(async () => true),
    });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.edit.execute({
      input: '@@:open src/a.ts\n@@:find\nold\n@@:rep\nnew',
    });
    expect(resolveGate).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: 'thread-1' }),
      'edit_file',
      expect.objectContaining({ path: 'src/a.ts' }),
    );
    expect(mock.calls).toHaveLength(1);
  });

  it('edit 渲染细节走旁路通道：模型文本无尾注，细节可按 toolCallId 取回', async () => {
    const mock = createMockClient({
      content: [{ type: 'text', text: 'Updated a.txt' }],
      details: { checkoutNotice: 'Edited worktree: feature (session: main)' },
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.edit.execute(
      { input: '[a.txt#AB12]\nPUT 1.=1:\n+new' },
      { toolCallId: 'tc-native-details-1' },
    );
    expect(String(output)).not.toContain('yuna-tool-details');
    expect(String(output)).toContain('Updated a.txt');
    expect(takeToolRenderDetails('tc-native-details-1')).toEqual({
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
  });

  it('read 渲染细节走旁路通道：截断统计可按 toolCallId 取回', async () => {
    const mock = createMockClient({
      content: [{ type: 'text', text: '1:a' }],
      details: {
        kind: 'file',
        truncation: {
          truncated: true,
          truncatedBy: 'lines',
          totalLines: 10,
          outputLines: 2,
        },
        nextOffset: 3,
      },
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute(
      { path: 'a.ts' },
      { toolCallId: 'tc-native-read-details-1' },
    );
    expect(String(output)).not.toContain('yuna-tool-details');
    expect(takeToolRenderDetails('tc-native-read-details-1')).toEqual({
      read: {
        truncated: true,
        truncatedBy: 'lines',
        totalLines: 10,
        outputLines: 2,
        nextOffset: 3,
      },
    });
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

  it('bash 能力开关：pty/服务关闭时显式拒绝且不进入 worker；async 参数已移除', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'out' }] });
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      ptyEnabled: false,
      // info serviceEnabled 缺省视为关闭（与设置默认 false 一致）
    });
    const entries = await buildIdeNativeToolEntries(options);
    // PTY 关闭
    const ptyOut = await entries.bash.execute({ command: 'ls', pty: true });
    expect(String(ptyOut)).toContain('agent.ptyChannelEnabled');
    // 持久服务关闭
    const serviceOut = await entries.bash.execute({ command: 'serve', name: 'api' });
    expect(String(serviceOut)).toContain('agent.serviceChannelEnabled');
    expect(mock.calls).toHaveLength(0);
  });

  it('bash 服务开关开启时 service 参数透传', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'out' }] });
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      serviceEnabled: true,
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.bash.execute({ command: 'serve', name: 'api' });
    expect(output).toBe('out');
    expect(mock.calls[0].params).toEqual({ command: 'serve', name: 'api' });
  });

  it('bash CRITICAL 危险命令：规则放行也降级审批，拒绝时不进入 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'out' }] });
    const resolveGate = jest.fn(() => ({ action: 'pass' as const }));
    const waitApproval = jest.fn(async () => false);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate,
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.bash.execute({ command: 'rm -rf /' });
    // info 规则 pass 被降级为 ask，进入审批等待
    expect(waitApproval).toHaveBeenCalledTimes(1);
    expect(String(output)).toContain('危险命令');
    expect(mock.calls).toHaveLength(0);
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

  it('bash 成功后按 argv 精确解析 git push 并失效目标仓库 PR 行', async () => {
    // info 执行后失效链路：命令串 + 工作区根 + exitCode 0 三参透传（目标解析在核心内完成）
    const spy = jest
      .spyOn(forgeInvalidationModule, 'invalidateForgeCacheForBashResult')
      .mockResolvedValue(undefined);
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'pushed' }] });
      const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.bash.execute({ command: 'git push origin main' });
      // info 失效为 fire-and-forget 异步链：等一个宏任务让调用落定
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(spy).toHaveBeenCalledWith('git push origin main', options.workspaceRoot, { exitCode: 0 });
    } finally {
      spy.mockRestore();
    }
  });

  it('bash 失败时不触发执行后失效', async () => {
    const spy = jest
      .spyOn(forgeInvalidationModule, 'invalidateForgeCacheForBashResult')
      .mockResolvedValue(undefined);
    try {
      const mock = createMockClient({
        content: [{ type: 'text', text: 'rejected' }],
        isError: true,
      });
      const { options } = buildOptions({ client: mock, interaction: { threadId: 'thread-1' } });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.bash.execute({ command: 'git push origin main' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('ideNativeTools read 图片 ?q= 分流接线', () => {
  it('read 普通图片路径剥 ?q= 后进 worker，本地图片不再附文本指引', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '[image resource]' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'shot.png?q=图里有几个按钮' });
    expect(mock.calls[0].params).toEqual({ path: 'shot.png' });
    // info 本地图片目标优先内联；测试文件不存在时回落 worker，输出不再追加 ?q= 文本指引
    expect(String(output)).toBe('[image resource]');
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

describe('ideNativeTools read history://current 上下文穿线', () => {
  it('urlSession 的实验开关与分支读取器透传到读上下文（不再误报门禁错误）', async () => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeHistoryUrlHandler());
    try {
      const { options } = buildOptions({
        urlSession: {
          workspaceRoot: os.tmpdir(),
          threadId: 'thread-hist',
          experimentalContextManagement: true,
          getSessionBranch: () => [],
        },
      });
      const entries = await buildIdeNativeToolEntries(options);
      const output = String(await entries.read.execute({ path: 'history://current/full' }));
      expect(output).not.toContain('需开启实验性上下文管理');
    } finally {
      IdeUrlRouter.resetForTests();
    }
  });
});

describe('ideNativeTools grep/glob URL 作用域搜索接线', () => {
  /** 基础构建选项 + urlSession（URL 分流上下文激活） */
  function buildUrlOptions(overrides?: Record<string, unknown>) {
    return buildOptions({
      urlSession: { workspaceRoot: os.tmpdir(), threadId: 'thread-1' },
      ...overrides,
    });
  }

  it('grep path 为内部 URL（ide://）时走 enumerate 内容搜索分支，不进 worker', async () => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeBuiltinDocsUrlHandler());
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: '不该出现' }] });
      const { options } = buildUrlOptions({ client: mock });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.grep.execute({ pattern: 'IDE', path: 'ide://' });
      // info 搜索分支命中：返回 URL+正文清单，worker 不参与
      expect(String(output)).toContain('ide://');
      expect(mock.calls).toHaveLength(0);
    } finally {
      IdeUrlRouter.resetForTests();
    }
  });

  it('glob path 为内部 URL（ide://）时走 enumerate 通配匹配分支', async () => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeBuiltinDocsUrlHandler());
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: '不该出现' }] });
      const { options } = buildUrlOptions({ client: mock });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.glob.execute({ pattern: 'ide://*', path: 'ide://' });
      expect(String(output)).toContain('ide://');
      expect(mock.calls).toHaveLength(0);
    } finally {
      IdeUrlRouter.resetForTests();
    }
  });

  it('grep URL 作用域无命中返回统计文案', async () => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeBuiltinDocsUrlHandler());
    try {
      const mock = createMockClient({ content: [] });
      const { options } = buildUrlOptions({ client: mock });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.grep.execute({ pattern: 'zzz-不会命中的模式zzz', path: 'ide://' });
      expect(String(output)).toContain('No matches in ide://');
      expect(mock.calls).toHaveLength(0);
    } finally {
      IdeUrlRouter.resetForTests();
    }
  });

  it('grep 普通本地路径不回归：URL 搜索分支跳过，透传 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'src|1:hit' }] });
    const { options } = buildUrlOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.grep.execute({ pattern: 'hit', path: 'src' });
    expect(output).toBe('src|1:hit');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].tool).toBe('grep');
    expect(mock.calls[0].params).toEqual({ pattern: 'hit', path: 'src' });
  });

  it('grep 未注册 scheme 的 URL：搜索分支返回 null 后走原管道透传 worker', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '原管道诊断' }] });
    const { options } = buildUrlOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.grep.execute({ pattern: 'hit', path: 'custom://x' });
    expect(output).toBe('原管道诊断');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].params).toEqual({ pattern: 'hit', path: 'custom://x' });
  });
});

describe('ideNativeTools `<file>:conflict://N` 误拼前缀归一接线', () => {
  const CONFLICT_FILE = '<<<<<<< HEAD\nours-line\n=======\ntheirs-line\n>>>>>>> branch\n';

  /** 准备带冲突标记的工作区文件并登记冲突块（threadId 隔离；各用例独立线程防登记串扰） */
  async function setupConflictWorkspace(root: string, threadId: string): Promise<string> {
    const abs = path.join(root, 'w.ts');
    await fs.writeFile(abs, CONFLICT_FILE, 'utf8');
    await readConflictsSelector(threadId, abs, 'w.ts');
    return abs;
  }

  it('read `<file>:conflict://N`：前缀归一后经 conflict:// 读出冲突块并附剥离说明', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-conflict-'));
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeConflictUrlHandler());
    try {
      await setupConflictWorkspace(root, 'thread-conflict-read');
      const mock = createMockClient({ content: [] });
      const { options } = buildOptions({
        client: mock,
        urlSession: { workspaceRoot: root, threadId: 'thread-conflict-read' },
      });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.read.execute({ path: 'w.ts:conflict://1' });
      // info 归一后走 conflict:// URL 读：命中登记块内容 + 前缀剥离说明
      expect(String(output)).toContain('ours-line');
      expect(String(output)).toContain('theirs-line');
      expect(String(output)).toContain('stripped erroneous');
      // info URL 分流接管，worker 不参与
      expect(mock.calls).toHaveLength(0);
    } finally {
      IdeUrlRouter.resetForTests();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('write `<file>:conflict://N`：前缀归一后经 conflict:// splice 写并附剥离说明', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-conflict-w-'));
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeConflictUrlHandler());
    try {
      const abs = await setupConflictWorkspace(root, 'thread-conflict-write');
      const mock = createMockClient({ content: [] });
      const { options } = buildOptions({
        client: mock,
        urlSession: { workspaceRoot: root, threadId: 'thread-conflict-write' },
        urlDispatchEnabled: true,
        requestUrlApproval: jest.fn(async () => true),
      });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.write.execute({ path: 'w.ts:conflict://1', content: '@ours' });
      expect(String(output)).toContain('Resolved conflict #1');
      expect(String(output)).toContain('stripped erroneous');
      // info splice 已落盘：冲突标记消失、选中侧内容保留
      const after = await fs.readFile(abs, 'utf8');
      expect(after).toContain('ours-line');
      expect(after).not.toContain('=======');
      expect(mock.calls).toHaveLength(0);
    } finally {
      IdeUrlRouter.resetForTests();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('裸 conflict://N 不误剥（无前缀时原样分流）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-conflict-bare-'));
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(new IdeConflictUrlHandler());
    try {
      await setupConflictWorkspace(root, 'thread-conflict-bare');
      const mock = createMockClient({ content: [] });
      const { options } = buildOptions({
        client: mock,
        urlSession: { workspaceRoot: root, threadId: 'thread-conflict-bare' },
      });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.read.execute({ path: 'conflict://1' });
      expect(String(output)).toContain('ours-line');
      expect(String(output)).not.toContain('stripped erroneous');
    } finally {
      IdeUrlRouter.resetForTests();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('ideNativeTools write 读投影回声守卫', () => {
  it('内容以读分页通知结尾且短于现文件时拒绝回写，不进入 worker', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-projection-'));
    try {
      await fs.writeFile(path.join(root, 'a.ts'), `const full = "${'x'.repeat(200)}";`, 'utf8');
      const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
      const { options } = buildOptions({ client: mock, workspaceRoot: root });
      const entries = await buildIdeNativeToolEntries(options);
      const output = await entries.write.execute({
        path: 'a.ts',
        content: 'const full = "real con…";\n[Showing lines 1-2 of 3. Use offset=3 to continue]',
      });
      expect(String(output)).toContain('offset/limit');
      expect(String(output)).toContain('Re-read');
      expect(mock.calls).toHaveLength(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('新建文件不触发投影守卫（无可覆盖内容）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-projection-new-'));
    try {
      const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
      const { options } = buildOptions({ client: mock, workspaceRoot: root });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.write.execute({
        path: 'new.ts',
        content: 'x\n[Showing lines 1-2 of 3. Use offset=3 to continue]',
      });
      expect(mock.calls).toHaveLength(1);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('截断读不登记完整可见，后续整文件回写被 read-before-write 拒绝', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-projection-seen-'));
    try {
      await fs.writeFile(path.join(root, 'a.ts'), 'a\nb\nc\nd\ne\nf\ng\nh\ni', 'utf8');
      const mock = createMockClient({
        content: [
          { type: 'text', text: 'a\nb\n\n[Showing lines 1-2 of 9. Use offset=3 to continue]' },
        ],
      });
      const { options } = buildOptions({ client: mock, workspaceRoot: root });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.read.execute({ path: 'a.ts' });
      const output = await entries.write.execute({ path: 'a.ts', content: 'fresh content' });
      expect(String(output)).toContain('read_required');
      // info 截断读未满足完整可见，写请求不进入 worker
      expect(mock.calls).toHaveLength(1);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('ideNativeTools write/edit 审批键与审批提示数据接线', () => {
  it('write 审批挂起时携带规范文件键作为会话记忆 path（approvalKeyForFilePath 归一）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
    const waitApproval = jest.fn(async () => true);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '需批准' })),
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.write.execute({ path: 'a.txt', content: 'hi' });
    expect(waitApproval).toHaveBeenCalledTimes(1);
    const waitArg = (waitApproval.mock.calls as unknown[][])[0]![0] as {
      path?: string;
      args?: Record<string, unknown>;
    };
    // info 审批卡展示路径保持工作区相对（用户可读）
    expect(waitArg.path).toBe('a.txt');
    // info 会话记忆键 path 字段被规范文件键覆盖（绝对化 + symlink 穿越 + 大小写折叠）
    const abs = path.join(options.workspaceRoot, 'a.txt');
    expect(waitArg.args).toEqual({ path: approvalKeyForFilePath(abs) });
  });

  it('write 目标为目录时审批卡附一层清单详情（目录授权将放行什么）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-native-folder-detail-'));
    try {
      await fs.mkdir(path.join(root, 'target-dir'));
      await fs.writeFile(path.join(root, 'target-dir', 'inner.txt'), 'x', 'utf8');
      const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
      const waitApproval = jest.fn(async () => true);
      const { options } = buildOptions({
        client: mock,
        workspaceRoot: root,
        interaction: { threadId: 'thread-1' },
        resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '需批准' })),
        waitApproval,
      });
      const entries = await buildIdeNativeToolEntries(options);
      await entries.write.execute({ path: 'target-dir', content: '' });
      const waitArg = (waitApproval.mock.calls as unknown[][])[0]![0] as {
        detail?: string;
      };
      // info 目录目标：detail 附一层清单（含目录条目名与授权语义）
      expect(String(waitArg.detail)).toContain('目录目标');
      expect(String(waitArg.detail)).toContain('inner.txt');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('write 文件目标不附目录清单详情（路径展示已足够）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'ok' }] });
    const waitApproval = jest.fn(async () => true);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '需批准' })),
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.write.execute({ path: 'a.txt', content: 'hi' });
    const waitArg = (waitApproval.mock.calls as unknown[][])[0]![0] as {
      detail?: string;
    };
    expect(waitArg.detail).toBeUndefined();
  });

  it('bash 审批不携带文件记忆键与目录详情（命令走 command 通道）', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: 'out' }] });
    const waitApproval = jest.fn(async () => false);
    const { options } = buildOptions({
      client: mock,
      interaction: { threadId: 'thread-1' },
      resolveGate: jest.fn(() => ({ action: 'ask' as const, reason: '需批准' })),
      waitApproval,
    });
    const entries = await buildIdeNativeToolEntries(options);
    await entries.bash.execute({ command: 'echo hi' });
    const waitArg = (waitApproval.mock.calls as unknown[][])[0]![0] as {
      args?: Record<string, unknown>;
      detail?: string;
    };
    expect(waitArg.args).toBeUndefined();
    expect(waitArg.detail).toBeUndefined();
  });
});

describe('ideNativeTools read JSON 查询', () => {
  it('本地求值 path?q=，不把查询串传给 worker', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-read-json-'));
    try {
      await fs.writeFile(
        path.join(root, 'data.json'),
        JSON.stringify({ name: 'demo', items: [{ id: 1 }, { id: 2 }] }),
        'utf8',
      );
      const mock = createMockClient({ content: [{ type: 'text', text: 'worker' }] });
      const { options } = buildOptions({ client: mock, workspaceRoot: root });
      const entries = await buildIdeNativeToolEntries(options);
      const output = String(await entries.read.execute({ path: 'data.json?q=.items[].id' }));
      expect(output).toContain('[data.json?q=.items[].id]');
      expect(output).toContain('1');
      expect(output).toContain('2');
      expect(mock.calls).toHaveLength(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('非 JSON 路径的 ?q= 仍按原管道剥离查询串', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '原文' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.read.execute({ path: 'notes.txt?q=whatever' });
    expect(output).toBe('原文');
    expect(mock.calls[0]?.params).toEqual({ path: 'notes.txt' });
  });
});

describe('ideNativeTools 原生检索截断提示接线', () => {
  it('grep 总量上限（N+）追加 INCOMPLETE 提示', async () => {
    const mock = createMockClient({
      content: [
        {
          type: 'text',
          text: 'Showing files 1-20 of 482+. Use skip=20 for the next page, or narrow paths/pattern.',
        },
      ],
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.grep.execute({ pattern: 'import', path: 'src' });
    expect(String(output)).toContain('match limit reached');
    expect(String(output)).toContain('results are INCOMPLETE');
  });

  it('glob 结果数上限追加结果数提示', async () => {
    const mock = createMockClient({
      content: [{ type: 'text', text: '# src/\na.ts' }],
      details: { fileCount: 200, resultLimitReached: 200, truncated: true },
    });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.glob.execute({ pattern: '**/*.ts' });
    expect(String(output)).toContain('result limit reached');
    expect(String(output)).toContain('only the first 200 paths');
  });

  it('无截断标记时不追加提示', async () => {
    const mock = createMockClient({ content: [{ type: 'text', text: '# src/\na.ts' }] });
    const { options } = buildOptions({ client: mock });
    const entries = await buildIdeNativeToolEntries(options);
    const output = await entries.grep.execute({ pattern: 'import', path: 'src' });
    expect(String(output)).not.toContain('match limit reached');
  });
});

describe('read rev 翻译为 git://show', () => {
  it('相对路径翻译并在选择器前后保持可解析', () => {
    expect(translateReadRevPath('src/a.ts', 'HEAD')).toBe('git://show/HEAD:src/a.ts');
    expect(translateReadRevPath('src/a.ts:10-20', 'main')).toBe('git://show/main:src/a.ts:10-20');
  });

  it('绝对路径或内部 URL 不翻译', () => {
    expect(translateReadRevPath('/abs/a.ts', 'HEAD')).toBeUndefined();
    expect(translateReadRevPath('local://x.txt', 'HEAD')).toBeUndefined();
  });
});
