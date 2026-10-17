// info debug（DAP）details 解析测试：threads/variables/breakpoints/evaluation/memory/output 五形态 + 解析失败回退

import { parseDebugDetails } from '../proxy/debugDetailsView';

describe('parseDebugDetails', () => {
  /** threads 形态：提取线程列表 payload */
  it('threads 形态提取线程列表', () => {
    const view = parseDebugDetails('threads', {
      details: { threads: [{ id: 1, name: 'main' }] },
    });
    expect(view.group).toBe('inspect');
    expect(view.action).toBe('threads');
    expect(view.ok).toBe(true);
    expect(view.payload).toEqual({ threads: [{ id: 1, name: 'main' }] });
    expect(view.fallbackText).toBe('');
  });

  /** variables 形态：提取变量列表 payload */
  it('variables 形态提取变量列表', () => {
    const view = parseDebugDetails('variables', {
      details: {
        variables: [
          { name: 'count', value: '3', type: 'number' },
          { name: 'user', value: '{...}', type: 'Object', variablesReference: 12 },
        ],
      },
    });
    expect(view.group).toBe('inspect');
    expect(view.payload).toEqual({
      variables: [
        { name: 'count', value: '3', type: 'number' },
        { name: 'user', value: '{...}', type: 'Object', variablesReference: 12 },
      ],
    });
  });

  /** breakpoints 形态：断点记录 payload */
  it('set_breakpoint 形态提取断点记录', () => {
    const view = parseDebugDetails('set_breakpoint', {
      details: {
        breakpoints: [{ line: 42, verified: true, condition: 'x > 1' }],
      },
    });
    expect(view.group).toBe('breakpoint');
    expect(view.ok).toBe(true);
    expect(view.payload).toEqual({
      breakpoints: [{ line: 42, verified: true, condition: 'x > 1' }],
    });
  });

  /** evaluate 形态：求值结果 payload */
  it('evaluate 形态提取求值结果', () => {
    const view = parseDebugDetails('evaluate', {
      details: {
        evaluation: { result: '42', type: 'number', variablesReference: 0 },
      },
    });
    expect(view.group).toBe('eval');
    expect(view.payload).toEqual({
      evaluation: { result: '42', type: 'number', variablesReference: 0 },
    });
  });

  /** memory 形态：内存读取 payload */
  it('read_memory 形态提取内存数据', () => {
    const view = parseDebugDetails('read_memory', {
      details: { memoryAddress: '0x7fff', memoryData: 'AQID', unreadableBytes: 0 },
    });
    expect(view.group).toBe('memory');
    expect(view.payload).toEqual({
      memoryAddress: '0x7fff',
      memoryData: 'AQID',
      unreadableBytes: 0,
    });
  });

  /** launch 形态：会话快照分组 */
  it('launch 形态提取会话快照', () => {
    const view = parseDebugDetails('launch', {
      details: { snapshot: { state: 'running', adapter: 'debugpy', program: 'app.py' } },
    });
    expect(view.group).toBe('session');
    expect(view.ok).toBe(true);
    expect(view.payload).toEqual({
      snapshot: { state: 'running', adapter: 'debugpy', program: 'app.py' },
    });
  });

  /** output 形态：文本输出 */
  it('output 形态提取输出文本', () => {
    const view = parseDebugDetails('output', {
      details: { output: 'hello debug' },
    });
    expect(view.group).toBe('text');
    expect(view.payload).toEqual({ output: 'hello debug' });
  });

  /** isError 结果：ok=false 且 group 保持 action 语义分组 */
  it('isError 结果标记 ok=false', () => {
    const view = parseDebugDetails('launch', {
      isError: true,
      details: { output: 'adapter not found' },
    });
    expect(view.ok).toBe(false);
    expect(view.group).toBe('session');
    expect(view.payload).toEqual({ output: 'adapter not found' });
  });

  /** details 缺失：payload=null 且 fallbackText 兜底 */
  it('details 缺失时回退 fallbackText', () => {
    const view = parseDebugDetails('stack_trace', {
      content: [{ type: 'text', text: 'Stack trace:\n- #0 main @ app.go:10' }],
    });
    expect(view.payload).toBeNull();
    expect(view.fallbackText).toContain('Stack trace:');
  });

  /** result 整体非对象：极端形态兜底不抛错 */
  it('非法 result 形态兜底不抛错', () => {
    const view = parseDebugDetails('threads', 'raw-string-result');
    expect(view.payload).toBeNull();
    expect(view.fallbackText).toBe('raw-string-result');
    expect(view.ok).toBe(true);
  });

  /** details 非对象：同样兜底 */
  it('details 非对象时回退 fallbackText', () => {
    const view = parseDebugDetails('variables', { details: 42 });
    expect(view.payload).toBeNull();
  });

  /** 未知 action：落入 text 兜底分组 */
  it('未知 action 落入 text 分组', () => {
    const view = parseDebugDetails('mystery', { details: { output: 'x' } });
    expect(view.group).toBe('text');
  });
});
