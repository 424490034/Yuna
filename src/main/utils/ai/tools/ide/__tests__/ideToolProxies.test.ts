// info IDE 代理工具测试：目录映射、审批/只读标记、RPC 入参透传、TOOL_ERROR 语义、toModelOutput、分档描述刷新

import { runWithRequestContext } from '../../../../aiRuntime/core/requestContext';
import { IdeToolRpcError, type IdeToolCallInput } from '../clientTypes';
import type { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import {
  createIdeToolProxies,
  DEBUG_READONLY_ACTIONS,
  isDebugReadonlyAction,
  refreshIdeToolProxyDescriptions,
} from '../proxy/ideToolProxies';
import { IDE_TOOL_NAMES } from '../protocol';
import { getIdeToolCatalogEntry } from '../proxy/ideToolCatalog';

/** 构造 mock worker 客户端（call 为 jest.fn） */
function makeMockClient(): { client: IdeToolWorkerClient; calls: IdeToolCallInput[]; callFn: jest.Mock } {
  const calls: IdeToolCallInput[] = [];
  const callFn = jest.fn(async (input: IdeToolCallInput) => {
    calls.push(input);
    return { content: [{ type: 'text', text: `done:${input.tool}` }] };
  });
  const client = { call: callFn } as unknown as IdeToolWorkerClient;
  return { client, calls, callFn };
}

describe('IDE 代理工具', () => {
  it('工具套件名称/描述/参数 schema 与 IDE 原版目录一致', () => {
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    // info 内核 LSP 与 eval 不经代理层产出（LSP 由注册面提供、eval 目录条目待接入），其余与协议白名单一致
    expect(tools.map((tool) => tool.name)).toEqual(
      IDE_TOOL_NAMES.filter((name) => name !== 'lsp'),
    );
    for (const tool of tools) {
      const entry = getIdeToolCatalogEntry(tool.name as 'read');
      expect(tool.description).toBe(entry.description);
      expect(tool.parameters).toEqual(entry.parameters);
    }
  });

  it('工具集包含 ast_edit 且代理可创建', () => {
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    expect(IDE_TOOL_NAMES).toContain('ast_edit');
    expect(tools.some((tool) => tool.name === 'ast_edit')).toBe(true);
  });

  it('eval 按危险工具强制审批且参数透传', async () => {
    const { client, calls } = makeMockClient();
    const tools = createIdeToolProxies({ client });
    const evalTool = tools.find((tool) => tool.name === 'eval');
    expect(evalTool?.dangerous).toBe(true);
    expect(evalTool?.forceApproval).toBe(true);
    expect(evalTool?.readOnly).toBe(false);
    await evalTool?.executeWithContext?.({ language: 'js', code: '1 + 1' } as never, {
      toolCallId: 'tc-eval',
      runId: 'r1',
      sessionKey: 'thread-1',
      timestamp: Date.now(),
    });
    expect(calls[0].tool).toBe('eval');
    expect(calls[0].params).toEqual({ language: 'js', code: '1 + 1' });
  });

  it('审批/只读标记：write/edit/ast_edit/bash 强审批，read/grep/glob/ast_grep 只读', () => {
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const mutating of ['write', 'edit', 'ast_edit', 'bash']) {
      const tool = byName.get(mutating);
      expect(tool?.dangerous).toBe(true);
      expect(tool?.forceApproval).toBe(true);
      expect(tool?.readOnly).toBe(false);
    }
    for (const readonlyTool of ['read', 'grep', 'glob', 'ast_grep', 'think']) {
      const tool = byName.get(readonlyTool);
      expect(tool?.dangerous).toBe(false);
      expect(tool?.forceApproval).toBe(false);
      expect(tool?.readOnly).toBe(true);
    }
  });

  it('executeWithContext 透传会话/工作目录/中止信号/超时', async () => {
    const { client, calls } = makeMockClient();
    const [readTool] = createIdeToolProxies({ client });
    const controller = new AbortController();
    await readTool.executeWithContext?.({ path: 'a.txt' } as never, {
      toolCallId: 'tc-1',
      signal: controller.signal,
      runId: 'r1',
      sessionKey: 'agent-session:42',
      timestamp: Date.now(),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].sessionKey).toBe('agent-session:42');
    expect(calls[0].cwd).toBe(process.cwd());
    expect(calls[0].tool).toBe('read');
    expect(calls[0].signal).toBe(controller.signal);
    expect(calls[0].timeoutMs).toBeGreaterThan(0);
    expect(calls[0].params).toEqual({ path: 'a.txt' });
  });

  it('请求上下文注入 conversationId/modelId（IDE 模型分档挂点）', async () => {
    const { client, calls } = makeMockClient();
    const [editTool] = createIdeToolProxies({ client }).filter((tool) => tool.name === 'edit');
    await runWithRequestContext({ conversationId: 'conv-9', modelId: 'deepseek-chat' }, async () => {
      await editTool.executeWithContext?.({ input: 'x' } as never, {
        toolCallId: 'tc-2',
        runId: '',
        sessionKey: '',
        timestamp: Date.now(),
      });
    });
    expect(calls[0].sessionKey).toBe('conv-9');
    expect(calls[0].model).toBe('deepseek-chat');
  });

  it('execute（无上下文）回落共享会话键', async () => {
    const { client, calls } = makeMockClient();
    const [globTool] = createIdeToolProxies({ client }).filter((tool) => tool.name === 'glob');
    await globTool.execute({ pattern: '**/*.ts' } as never);
    expect(calls[0].sessionKey).toBe('IDE-shared');
  });

  it('TOOL_ERROR 转为 isError 结果（对模型即真实结果）', async () => {
    const { client, callFn } = makeMockClient();
    callFn.mockRejectedValueOnce(new IdeToolRpcError('TOOL_ERROR', '文件不存在', false));
    const [writeTool] = createIdeToolProxies({ client }).filter((tool) => tool.name === 'write');
    const result = (await writeTool.execute({ path: 'x' } as never)) as { isError?: boolean };
    expect(result.isError).toBe(true);
    expect(result).toMatchObject({ content: [{ type: 'text', text: '文件不存在' }] });
  });

  it('非 TOOL_ERROR 的 RPC 异常原样上抛', async () => {
    const { client, callFn } = makeMockClient();
    callFn.mockRejectedValueOnce(new IdeToolRpcError('CRASHED', 'worker 已退出', true));
    const [readTool] = createIdeToolProxies({ client });
    await expect(readTool.execute({ path: 'x' } as never)).rejects.toMatchObject({ code: 'CRASHED' });
  });

  it('CANCELLED 异常原样上抛（不转 isError，保持中止语义）', async () => {
    const { client, callFn } = makeMockClient();
    callFn.mockRejectedValueOnce(new IdeToolRpcError('CANCELLED', '调用已中止', false));
    const [readTool] = createIdeToolProxies({ client });
    await expect(readTool.execute({ path: 'x' } as never)).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('toModelOutput 拼接 content 块 text', async () => {
    const { client } = makeMockClient();
    const tools = createIdeToolProxies({ client });
    const ideToolResult = {
      content: [
        { type: 'text', text: '第一段' },
        { type: 'text', text: '第二段' },
      ],
    };
    const output = await tools[0].toModelOutput?.({ toolCallId: 'tc-3', input: {}, output: ideToolResult });
    expect(output).toEqual({ type: 'text', value: '第一段\n第二段' });
  });

  it('glob 结果追加文件总数与截断状态', async () => {
    const { client } = makeMockClient();
    const globTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'glob');
    const output = await globTool?.toModelOutput?.({
      toolCallId: 'tc-4',
      input: {},
      output: {
        content: [{ type: 'text', text: 'a.ts\nb.ts' }],
        details: { fileCount: 2, truncated: true },
      },
    });
    expect(output).toEqual({ type: 'text', value: 'a.ts\nb.ts\n[glob: 2 files, truncated]' });
  });

  it('read details 截断与 nextOffset 透传到模型可见尾注', async () => {
    const { client } = makeMockClient();
    const readTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'read');
    const output = await readTool?.toModelOutput?.({
      toolCallId: 'tc-read',
      input: {},
      output: {
        content: [{ type: 'text', text: 'line body' }],
        details: {
          truncation: { truncated: true, truncatedBy: 'lines', totalLines: 500, outputLines: 100 },
          meta: { truncation: { nextOffset: 101 } },
        },
      },
    });
    expect(output).toEqual({
      type: 'text',
      value:
        'line body\n[read truncated; by lines; 500 lines total; continue with :101-]',
    });
  });

  it('grep details 触顶/翻页/二进制命中不丢失', async () => {
    const { client } = makeMockClient();
    const grepTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'grep');
    const output = await grepTool?.toModelOutput?.({
      toolCallId: 'tc-grep',
      input: {},
      output: {
        content: [{ type: 'text', text: 'hit' }],
        details: {
          fileLimitReached: true,
          nextSkip: 200,
          binaryMatches: ['bin/a.bin'],
          missingPaths: ['missing/dir'],
        },
      },
    });
    expect(output).toEqual({
      type: 'text',
      value:
        'hit\n[grep truncated; narrow the scope or page further; continue with skip=200; binary matches: bin/a.bin; missing paths: missing/dir]',
    });
  });
});

describe('debug（DAP）action 分级审批', () => {
  /** 引擎同口径只读 action 清单（与 DEBUG_READONLY_ACTIONS 断言 1:1） */
  const ENGINE_READONLY_ACTIONS = [
    'output',
    'threads',
    'stack_trace',
    'scopes',
    'variables',
    'disassemble',
    'read_memory',
    'loaded_sources',
    'modules',
    'sessions',
  ];

  /** 执行类 action 清单（launch/attach/流控/求值/内存写/自定义/终止/断点写操作） */
  const EXEC_ACTIONS = [
    'launch',
    'attach',
    'continue',
    'step_over',
    'step_in',
    'step_out',
    'pause',
    'evaluate',
    'write_memory',
    'custom_request',
    'terminate',
    'set_breakpoint',
    'remove_breakpoint',
    'set_instruction_breakpoint',
    'remove_instruction_breakpoint',
    'data_breakpoint_info',
    'set_data_breakpoint',
    'remove_data_breakpoint',
  ];

  /** 只读 action 集合与引擎语义 1:1（10 项） */
  it('DEBUG_READONLY_ACTIONS 与引擎只读语义 1:1', () => {
    expect([...DEBUG_READONLY_ACTIONS].sort()).toEqual([...ENGINE_READONLY_ACTIONS].sort());
    expect(isDebugReadonlyAction('threads')).toBe(true);
    expect(isDebugReadonlyAction('launch')).toBe(false);
    // 未知/缺省 action 一律按执行类处理
    expect(isDebugReadonlyAction('unknown_action')).toBe(false);
    expect(isDebugReadonlyAction(undefined)).toBe(false);
    expect(isDebugReadonlyAction(42)).toBe(false);
  });

  /** debug 代理暴露 needsApprovalInput：只读免审批、执行类强审批 */
  it('debug 代理按 action 动态审批', () => {
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const debugTool = tools.find((tool) => tool.name === 'debug');
    expect(debugTool).toBeDefined();
    expect(typeof debugTool?.needsApprovalInput).toBe('function');
    for (const action of ENGINE_READONLY_ACTIONS) {
      expect(debugTool?.needsApprovalInput?.({ action })).toBe(false);
    }
    for (const action of EXEC_ACTIONS) {
      expect(debugTool?.needsApprovalInput?.({ action })).toBe(true);
    }
    // 缺 action 视为未知执行类 → 审批
    expect(debugTool?.needsApprovalInput?.({})).toBe(true);
    // debug 本体非 tool 级危险标记（分级由 needsApprovalInput 承担）
    expect(debugTool?.dangerous).toBe(false);
    expect(debugTool?.forceApproval).toBeUndefined();
  });

  /** 其余 8 工具无 needsApprovalInput（保持 tool 级逻辑不变） */
  it('非 debug 工具保持 tool 级审批逻辑不变', () => {
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const writeTool = tools.find((tool) => tool.name === 'write');
    expect(writeTool?.forceApproval).toBe(true);
    expect(writeTool?.needsApprovalInput).toBeUndefined();
    const readTool = tools.find((tool) => tool.name === 'read');
    expect(readTool?.readOnly).toBe(true);
    expect(readTool?.needsApprovalInput).toBeUndefined();
  });
});

/** 构造带 describe 的 mock 客户端（describe 为 jest.fn，可编程返回分档变体） */
function makeDescribeMockClient(
  describeFn: jest.Mock,
): IdeToolWorkerClient {
  return { describe: describeFn } as unknown as IdeToolWorkerClient;
}

describe('IDE 分档描述刷新（describe 动态接线）', () => {
  it('describe 成功后 edit 工具 description/parameters 更新为分档变体', async () => {
    const replaceSchema = { type: 'object', properties: { old_text: { type: 'string' } } };
    const describeFn = jest.fn(async (tool: string) => ({
      description: `replace 变体描述:${tool}`,
      parameters: replaceSchema,
    }));
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const result = await refreshIdeToolProxyDescriptions(tools, {
      model: 'deepseek-chat',
      client: makeDescribeMockClient(describeFn),
    });
    expect(result.refreshed).toEqual(['edit']);
    expect(result.failed).toEqual([]);
    expect(describeFn).toHaveBeenCalledWith('edit', 'deepseek-chat');
    const edit = tools.find((tool) => tool.name === 'edit');
    expect(edit?.description).toBe('replace 变体描述:edit');
    expect(edit?.parameters).toEqual(replaceSchema);
    // info 其余四件为静态描述，不参与刷新
    const read = tools.find((tool) => tool.name === 'read');
    expect(read?.description).toBe(getIdeToolCatalogEntry('read').description);
  });

  it('describe 失败 fail-open：保留 catalog 原值且计入 failed', async () => {
    const describeFn = jest.fn(async () => {
      throw new IdeToolRpcError('NOT_READY', 'worker 未就绪', true);
    });
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const result = await refreshIdeToolProxyDescriptions(tools, {
      model: 'deepseek-chat',
      client: makeDescribeMockClient(describeFn),
    });
    expect(result.refreshed).toEqual([]);
    expect(result.failed).toEqual(['edit']);
    const edit = tools.find((tool) => tool.name === 'edit');
    expect(edit?.description).toBe(getIdeToolCatalogEntry('edit').description);
    expect(edit?.parameters).toEqual(getIdeToolCatalogEntry('edit').parameters);
  });

  it('describe 超时 fail-open：挂起调用不阻塞刷新收口', async () => {
    const describeFn = jest.fn(
      () => new Promise<{ description: string; parameters: unknown }>(() => {}),
    );
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    const result = await refreshIdeToolProxyDescriptions(tools, {
      model: 'deepseek-chat',
      client: makeDescribeMockClient(describeFn),
      timeoutMs: 20,
    });
    expect(result.refreshed).toEqual([]);
    expect(result.failed).toEqual(['edit']);
  });

  it('model 缺省时透传 undefined（worker 按默认分档产出）', async () => {
    const describeFn = jest.fn(async (tool: string) => ({
      description: `desc:${tool}`,
      parameters: {},
    }));
    const tools = createIdeToolProxies({ client: makeMockClient().client });
    await refreshIdeToolProxyDescriptions(tools, { client: makeDescribeMockClient(describeFn) });
    expect(describeFn).toHaveBeenCalledWith('edit', undefined);
  });
});
