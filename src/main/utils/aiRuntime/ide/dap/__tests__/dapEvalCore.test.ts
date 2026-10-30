/**
 * DAP 变量与求值核心单测（注入宿主数据驱动）
 *
 * @jest-environment node
 */

import type { DapResponse } from '../dapProtocolCore';
import {
  evaluateDapExpression,
  fetchDapVariableTree,
  renderDapVariable,
  renderDapVariableTree,
} from '../dapEvalCore';

/** 请求调用记录 */
interface DapCallRecord {
  /** 命令名 */
  command: string;
  /** 命令参数 */
  args?: Record<string, unknown>;
}

/** 构造注入宿主：按命令路由固定响应并记录调用 */
function createFakeHost(
  routes: Record<string, (args: Record<string, unknown> | undefined) => Record<string, unknown>>,
): { host: { request: (command: string, args?: Record<string, unknown>) => Promise<DapResponse> }; calls: DapCallRecord[] } {
  const calls: DapCallRecord[] = [];
  return {
    calls,
    host: {
      async request(command: string, args?: Record<string, unknown>): Promise<DapResponse> {
        calls.push({ command, ...(args ? { args } : {}) });
        const route = routes[command];
      return {
        seq: 0,
        request_seq: 0,
        type: 'response',
        success: true,
        command,
        body: route ? route(args) : {},
      };
      },
    },
  };
}

/** 变量与作用域路由（含自引用环与嵌套对象） */
const VARIABLE_ROUTES = {
  scopes: () => ({
    scopes: [
      { name: 'Locals', variablesReference: 100, expensive: false },
      { name: 'Globals', variablesReference: 200, expensive: false },
    ],
  }),
  variables: (args: Record<string, unknown> | undefined) => {
    const reference = Number(args?.variablesReference);
    if (reference === 100) {
      return {
        variables: [
          { name: 'x', value: '42', type: 'int', variablesReference: 0 },
          { name: 'obj', value: '{...}', type: 'Foo', variablesReference: 101 },
          { name: 'selfRef', value: '<cyclic>', variablesReference: 100 },
        ],
      };
    }
    if (reference === 101) {
      return {
        variables: [{ name: 'inner', value: '"s"', type: 'string', variablesReference: 0 }],
      };
    }
    return { variables: [{ name: 'g', value: '1', variablesReference: 0 }] };
  },
  evaluate: () => ({ result: '42', type: 'int', variablesReference: 0 }),
};

describe('fetchDapVariableTree', () => {
  it('沿栈帧展开作用域与变量形成变量树', async () => {
    const { host, calls } = createFakeHost(VARIABLE_ROUTES);
    const tree = await fetchDapVariableTree(host, 7);
    expect(calls[0]).toEqual({ command: 'scopes', args: { frameId: 7 } });
    expect(tree.scopes.map((scope) => scope.name)).toEqual(['Locals', 'Globals']);
    const locals = tree.nodes[0];
    expect(locals.children).toHaveLength(3);
    const object = locals.children?.[1];
    expect(object?.name).toBe('obj');
    expect(object?.children?.[0]).toMatchObject({ name: 'inner', value: '"s"' });
    expect(tree.nodes[1].children?.[0]).toMatchObject({ name: 'g', value: '1' });
  });

  it('自引用变量按环路防护不再展开', async () => {
    const { host } = createFakeHost(VARIABLE_ROUTES);
    const tree = await fetchDapVariableTree(host, 7);
    const selfRef = tree.nodes[0].children?.[2];
    expect(selfRef?.name).toBe('selfRef');
    expect(selfRef?.children).toBeUndefined();
  });

  it('深度上限阻止更深层展开', async () => {
    const { host } = createFakeHost(VARIABLE_ROUTES);
    const tree = await fetchDapVariableTree(host, 7, { maxDepth: 1 });
    const object = tree.nodes[0].children?.[1];
    expect(object?.name).toBe('obj');
    expect(object?.children).toBeUndefined();
  });

  it('节点预算耗尽后停止展开', async () => {
    const { host } = createFakeHost(VARIABLE_ROUTES);
    const tree = await fetchDapVariableTree(host, 7, { maxNodes: 2 });
    const locals = tree.nodes[0];
    expect(locals.children).toHaveLength(2);
    expect(locals.children?.[1]?.children).toBeUndefined();
    expect(tree.nodes[1].children).toBeUndefined();
  });
});

describe('evaluateDapExpression', () => {
  it('携带表达式与帧上下文发起求值', async () => {
    const { host, calls } = createFakeHost(VARIABLE_ROUTES);
    const evaluation = await evaluateDapExpression(host, {
      expression: 'x + 1',
      frameId: 7,
      context: 'hover',
    });
    expect(evaluation.result).toBe('42');
    expect(evaluation.type).toBe('int');
    expect(calls[0]).toEqual({
      command: 'evaluate',
      args: { expression: 'x + 1', context: 'hover', frameId: 7 },
    });
  });

  it('缺省上下文为 repl 且不带空帧', async () => {
    const { host, calls } = createFakeHost(VARIABLE_ROUTES);
    await evaluateDapExpression(host, { expression: 'x' });
    expect(calls[0]).toEqual({
      command: 'evaluate',
      args: { expression: 'x', context: 'repl' },
    });
  });

  it('求值结果缺少类型字段时保持未定义', async () => {
    const { host } = createFakeHost({
      evaluate: () => ({ result: 'ok', variablesReference: 0 }),
    });
    const evaluation = await evaluateDapExpression(host, { expression: '1' });
    expect(evaluation.result).toBe('ok');
    expect(evaluation.type).toBeUndefined();
  });
});

describe('renderDapVariable', () => {
  it('带类型变量渲染为名称、类型与值', () => {
    expect(renderDapVariable({ name: 'x', value: '42', type: 'int' })).toBe('x: int = 42');
  });

  it('缺类型变量只渲染名称与值', () => {
    expect(renderDapVariable({ name: 'y', value: '"s"' })).toBe('y = "s"');
  });

  it('变量树按层级缩进渲染', async () => {
    const { host } = createFakeHost(VARIABLE_ROUTES);
    const tree = await fetchDapVariableTree(host, 7);
    const text = renderDapVariableTree(tree);
    expect(text).toBe(
      [
        'Locals',
        '  x: int = 42',
        '  obj: Foo = {...}',
        '    inner: string = "s"',
        '  selfRef = <cyclic>',
        'Globals',
        '  g = 1',
      ].join('\n'),
    );
  });
});
