/**
 * syntax guard worker 下沉宿主单测：真实 worker 解析 TS/JSON、区间/基线过滤、降级回退与生命周期。
 * 运行在独立 worker 线程内，不占主线程；测试用临时 TS 代码片段覆盖语法正确/错误场景。
 */
import {
  createSyntaxGuardWorker,
  guardFileSyntaxOffMain,
  disposeSyntaxGuardWorkerForTest,
  syntaxIssueKey,
} from '../editSyntaxGuardWorkerCore';
import { guardFileSyntax } from '../editSyntaxGuardCore';
import { filterSyntaxIssuesByRange } from '../editSyntaxGuardFrameCore';
import { syntaxGuardWorkerSource } from '../editSyntaxGuardWorkerSource';

/** 用一小段合法 TS 代码做真实解析（不依赖项目源码编译结果） */
const VALID_TS = 'const a: number = 1;\nexport const b = a + 2;\n';
/** 缺少闭合括号的 TS 代码（TS 解析诊断应报错） */
const BROKEN_TS = 'function f( { const x = 1;\n';

describe('editSyntaxGuardWorkerCore', () => {
  it('worker 源码可由 Function 解析（转义合法）', () => {
    expect(typeof syntaxGuardWorkerSource).toBe('string');
    expect(() => new Function(syntaxGuardWorkerSource)).not.toThrow();
    expect(() => new Function(syntaxGuardWorkerSource)).not.toThrow();
  });

  it('纯函数：区间过滤与差集键同口径', () => {
    const issues = [
      { line: 10, message: 'a' },
      { line: 40, message: 'b' },
    ];
    expect(filterSyntaxIssuesByRange(issues, [{ startLine: 10, endLine: 12 }])).toEqual([
      { line: 10, message: 'a' },
    ]);
    expect(syntaxIssueKey({ line: 3, message: 'm' })).toBe('3:m');
  });

  it('真实 worker 解析合法 TS 通过、语法错误 TS 报错（与主线程 guardFileSyntax 同口径）', async () => {
    const ok = await guardFileSyntaxOffMain({ relPath: 'demo.ts', content: VALID_TS });
    expect(ok.checked).toBe(true);
    expect(ok.ok).toBe(true);
    expect(ok.source).toBe('compiler');
    const bad = await guardFileSyntaxOffMain({ relPath: 'broken.ts', content: BROKEN_TS });
    expect(bad.checked).toBe(true);
    expect(bad.ok).toBe(false);
    expect(bad.source).toBe('compiler');
    expect(bad.issues.length).toBeGreaterThan(0);
    // 主线程原入口（同内容同口径）
    const direct = await guardFileSyntax('broken.ts', BROKEN_TS);
    expect(direct.ok).toBe(bad.ok);
  });

  it('编辑区间/基线差集过滤未改动区域旧问题', async () => {
    const baselineContent = 'const z = 2;\nexport const w = 3;\n';
    const content = 'const z = 2;\nexport const w = 3;\nfunction broken( {}\n';
    const withBaseline = await guardFileSyntaxOffMain({
      relPath: 'demo.ts',
      content,
      baselineContent,
    });
    // 从零产出诊断（基线合法）：只有末尾新增的 broken 函数是新增错误
    expect(withBaseline.ok).toBe(false);
    expect(withBaseline.issues.length).toBeGreaterThan(0);
    // 同内容但区间不含第 4 行（错误行）时，过滤为通过
    const outOfRangeBaseline = await guardFileSyntaxOffMain({
      relPath: 'demo.ts',
      content,
      baselineContent,
      ranges: [{ startLine: 1, endLine: 1 }],
    });
    expect(outOfRangeBaseline.ok).toBe(true);
    const outOfRange = await guardFileSyntaxOffMain({
      relPath: 'demo.ts',
      content,
      ranges: [{ startLine: 1, endLine: 1 }],
    });
    expect(outOfRange.ok).toBe(true);
  });

  it('JSON 走主线程精确解析：合法通过、非法报错并给行号', async () => {
    const ok = await guardFileSyntaxOffMain({ relPath: 'a.json', content: '{"a":1}' });
    expect(ok.ok).toBe(true);
    expect(ok.source).toBe('exact');
    const bad = await guardFileSyntaxOffMain({ relPath: 'a.json', content: '{\n"a": ,\n}' });
    expect(bad.ok).toBe(false);
    expect(bad.source).toBe('exact');
    expect(bad.issues[0].line).toBeGreaterThanOrEqual(1);
    expect(bad.issues[0].line).toBeLessThanOrEqual(3);
  });

  it('非脚本扩展名不检查（checked=false）', async () => {
    const res = await guardFileSyntaxOffMain({ relPath: 'readme.md', content: '# x' });
    expect(res.checked).toBe(false);
    expect(res.ok).toBe(true);
  });

  it('worker 启动失败/异常时降级括号启发式，不抛错不阻塞', async () => {
    const host = createSyntaxGuardWorker({
      createWorker: () => ({
        postMessage() {},
        on(event: 'message' | 'error' | 'exit', listener: ((value: unknown) => void) | ((error: Error) => void) | ((code: number) => void)) {
          if (event === 'error') {
            setTimeout(() => (listener as (err: Error) => void)(new Error('boom')), 0);
          }
        },
        terminate() {},
        unref() {},
      }),
    });
    const res = await host.guard({ relPath: 'demo.ts', content: 'const a = 1;\nexport const b = a;', ext: '.ts' });
    expect(res.checked).toBe(true);
    expect(res.ok).toBe(true);
    expect(res.source).toBe('heuristic');
    host.dispose();
    const badHost = createSyntaxGuardWorker({
      createWorker: () => ({
        postMessage() {
          throw new Error('worker dead');
        },
        on() {},
        terminate() {},
        unref() {},
      }),
    });
    const res2 = await badHost.guard({ relPath: 'x.ts', content: 'function f( {\n', ext: '.ts' });
    expect(res2.checked).toBe(true);
    expect(res2.ok).toBe(false);
    expect(res2.source).toBe('heuristic');
    badHost.dispose();
  });

  it('超时返回降级结果而不是无限挂起', async () => {
    const host = createSyntaxGuardWorker({
      requestTimeoutMs: 30,
      createWorker: () => ({
        postMessage() {},
        on() {},
        terminate() {},
        unref() {},
      }),
    });
    const started = Date.now();
    const res = await host.guard({ relPath: 'x.ts', content: 'const ok = 1;', ext: '.ts' });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.source).toBe('heuristic');
    host.dispose();
  });

  afterAll(() => {
    disposeSyntaxGuardWorkerForTest();
  });
});
