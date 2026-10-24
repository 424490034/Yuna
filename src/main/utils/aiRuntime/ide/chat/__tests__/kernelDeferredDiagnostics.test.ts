// info 内核 LSP 延迟诊断缓冲测试：指纹去重、原子取出、已投递记忆、格式化

import {
  clearKernelDeferredDiagnostics,
  formatKernelDiagnosticsMessage,
  pushKernelDeferredDiagnostics,
  takeKernelDeferredDiagnostics,
  type KernelDeferredDiagnosticsEntry,
} from '../kernelDeferredDiagnostics';

/** 构造条目 */
function makeEntry(path: string, messages: string[]): KernelDeferredDiagnosticsEntry {
  return { path, messages, summary: `${messages.length} issue(s)`, errored: true };
}

describe('pushKernelDeferredDiagnostics / takeKernelDeferredDiagnostics', () => {
  afterEach(() => {
    clearKernelDeferredDiagnostics('t1');
  });

  it('推入后原子取出并清空', () => {
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['a.ts:1:1 error x'])]);
    const taken = takeKernelDeferredDiagnostics('t1');
    expect(taken).toHaveLength(1);
    expect(taken[0].path).toBe('a.ts');
    // info 二次取出为空
    expect(takeKernelDeferredDiagnostics('t1')).toHaveLength(0);
  });

  it('同批指纹重复跳过', () => {
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['same'])]);
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['same'])]);
    expect(takeKernelDeferredDiagnostics('t1')).toHaveLength(1);
  });

  it('已投递指纹记忆防重复注入', () => {
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['same'])]);
    takeKernelDeferredDiagnostics('t1');
    // info 同内容再次到达：已投递记忆命中，不再入缓冲
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['same'])]);
    expect(takeKernelDeferredDiagnostics('t1')).toHaveLength(0);
  });

  it('新内容正常入缓冲', () => {
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['old'])]);
    takeKernelDeferredDiagnostics('t1');
    pushKernelDeferredDiagnostics('t1', [makeEntry('a.ts', ['new issue'])]);
    expect(takeKernelDeferredDiagnostics('t1')).toHaveLength(1);
  });

  it('空消息与空线程名拒绝', () => {
    pushKernelDeferredDiagnostics('t1', [{ path: 'a.ts', messages: [], summary: '', errored: false }]);
    pushKernelDeferredDiagnostics('', [makeEntry('a.ts', ['x'])]);
    expect(takeKernelDeferredDiagnostics('t1')).toHaveLength(0);
  });
});

describe('formatKernelDiagnosticsMessage', () => {
  it('带 deferred-diagnostics 标记与逐条消息', () => {
    const text = formatKernelDiagnosticsMessage([makeEntry('a.ts', ['a.ts:1:1 error x', 'a.ts:2:3 warning y'])]);
    expect(text).toContain('<deferred-diagnostics>');
    expect(text).toContain('a.ts — 2 issue(s)');
    expect(text).toContain('a.ts:1:1 error x');
    expect(text).toContain('</deferred-diagnostics>');
  });
});
