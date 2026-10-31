import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeConflictUrlHandler } from './ideConflictUrlCore';
import { scanConflictLines } from './ideConflictDetectCore';
import { clearConflictHistoriesForTests, getConflictHistory } from './ideConflictHistoryCore';
import { executeInternalUrlRead, executeInternalUrlWrite } from './ideUrlDispatch';
import { IdeUrlRouter } from './ideUrlRouterCore';
import { buildIdeXdevRuntime } from './ideXdevRuntimeCore';
import type { InternalUrl, ProtocolHandler, ResolveContext, WriteContext } from './ideUrlRouterTypes';

/** 最小 InternalUrl 桩（rawHref 即解析源） */
function makeUrl(rawHref: string): InternalUrl {
  return { rawHref, href: rawHref } as unknown as InternalUrl;
}

describe('IdeConflictUrlHandler', () => {
  let dir = '';

  beforeEach(() => {
    clearConflictHistoriesForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-conflict-url-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('spec 声明与 cfg 同形；无 promptDoc', () => {
    const handler = new IdeConflictUrlHandler();
    expect(handler.scheme).toBe('conflict');
    expect(handler.spec).toEqual({
      backing: 'virtual',
      // info 行选择器：conflict://<N>:5-20 按渲染块切片（读分页自源行号起算）
      selectors: 'lines',
      immutable: false,
      write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: expect.any(Function) },
    });
    expect((handler as ProtocolHandler).promptDoc).toBeUndefined();
    expect(handler.spec.write?.tier(makeUrl('conflict://1'), undefined, undefined)).toBe('write');
  });

  it('resolve 走 rawHref 渲染登记块并带源首行号', async () => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    getConflictHistory('t1').register(file, scanConflictLines(fs.readFileSync(file, 'utf-8').split('\n'), 1));
    const handler = new IdeConflictUrlHandler();
    const resource = await handler.resolve(makeUrl('conflict://1'), { session: { threadId: 't1' } } as ResolveContext);
    expect(resource.content).toContain('<<<<<<< H');
    expect(resource.sourcePath).toBe(file);
    // info 读分页/行号展示以载荷首行为源文件起始行
    expect(resource.sourceStartLine).toBe(1);
    // info 文档型资源（不再按离散值原样返回）：行选择器与分页生效
    expect(resource.shape).toBeUndefined();
  });

  it('resolve 首行为源行号偏移标注（载荷行数 + 源路径#起始行）', async () => {
    const file = path.join(dir, 'offset.ts');
    const body = ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'];
    // info 登记块从文件第 3 行起（前两行为无关内容）
    fs.writeFileSync(file, ['const a = 1;', 'const b = 2;', ...body].join('\n'), 'utf-8');
    getConflictHistory('t-off').register(file, scanConflictLines(fs.readFileSync(file, 'utf-8').split('\n'), 1));
    const handler = new IdeConflictUrlHandler();
    const resource = await handler.resolve(makeUrl('conflict://1'), { session: { threadId: 't-off' } } as ResolveContext);
    const lines = resource.content.split('\n');
    // info 首行标注：conflict://<载荷行数> lines from <源路径>#<载荷首行源行号>
    expect(lines[0]).toBe(`[conflict://${body.length} lines from ${file}#3]`);
    // info 标注行之后即载荷本体
    expect(lines.slice(1, 1 + body.length)).toEqual(body);
    expect(resource.sourceStartLine).toBe(3);
  });

  it('write 经 handler 落盘（verbatim 内容不剥离前缀）', async () => {
    const file = path.join(dir, 'b.ts');
    fs.writeFileSync(file, ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    getConflictHistory('t1').register(file, scanConflictLines(fs.readFileSync(file, 'utf-8').split('\n'), 1));
    const handler = new IdeConflictUrlHandler();
    const result = await handler.write(makeUrl('conflict://1'), '@ours', {
      session: { threadId: 't1' },
    } as WriteContext);
    expect(fs.readFileSync(file, 'utf-8')).toBe('o');
    expect(result?.content[0]).toEqual({ type: 'text', text: expect.stringContaining('#1') });
  });

  it('write 批量部分失败回执 isError（派发层按 error: 前缀呈现）', async () => {
    const diff3 = ['<<<<<<< H', 'o', '||||||| b', 'b', '=======', 't', '>>>>>>> y'];
    const twoWay = ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'];
    const okFile = path.join(dir, 'ok.ts');
    const badFile = path.join(dir, 'bad.ts');
    fs.writeFileSync(okFile, diff3.join('\n'), 'utf-8');
    fs.writeFileSync(badFile, twoWay.join('\n'), 'utf-8');
    const history = getConflictHistory('t-err');
    history.register(okFile, scanConflictLines(diff3, 1));
    history.register(badFile, scanConflictLines(twoWay, 1));
    const handler = new IdeConflictUrlHandler();
    // info @base 对 2-way 块必然失败 → ok.ts 成功、bad.ts 失败 = 部分失败
    const result = await handler.write(makeUrl('conflict://*'), '@base', {
      session: { threadId: 't-err' },
    } as WriteContext);
    expect(result?.isError).toBe(true);
    expect(fs.readFileSync(badFile, 'utf-8')).toBe(twoWay.join('\n'));
  });

  it('读分流：行选择器被剥离并按渲染块切片（spec.selectors=lines 端到端生效）', async () => {
    const file = path.join(dir, 'sel.ts');
    const body = ['<<<<<<< H', 'o1', 'o2', '=======', 't1', 't2', '>>>>>>> y'];
    fs.writeFileSync(file, body.join('\n'), 'utf-8');
    getConflictHistory('t-sel').register(file, scanConflictLines(body, 1));
    const router = IdeUrlRouter.instance();
    router.register(new IdeConflictUrlHandler());
    try {
      const text = await executeInternalUrlRead('conflict://1:1-4', {
        context: { session: { threadId: 't-sel' } } as ResolveContext,
      });
      if (text === null) throw new Error('read returned null');
      // info 选择器作用于 content：首行为源行号标注，其后是块内载荷行
      const sliced = text.split('\n');
      expect(sliced[0]).toMatch(/^\[conflict:\/\/\d+ lines from .+#1\]$/);
      expect(sliced.slice(1)).toEqual(['<<<<<<< H', 'o1', 'o2'].join('\n').split('\n'));
      // info 无选择器时返回标注行 + 整块
      const full = await executeInternalUrlRead('conflict://1', {
        context: { session: { threadId: 't-sel' } } as ResolveContext,
      });
      if (full === null) throw new Error('read returned null');
      const fullLines = full.split('\n');
      expect(fullLines[0]).toBe(`[conflict://${body.length} lines from ${file}#1]`);
      expect(fullLines.slice(1)).toEqual(body);
    } finally {
      router.unregister('conflict');
    }
  });

  it('写分流：verbatim 载荷由 handler 内部剥离快照头后落盘', async () => {
    const file = path.join(dir, 'w.ts');
    const body = ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'];
    fs.writeFileSync(file, body.join('\n'), 'utf-8');
    getConflictHistory('t-w').register(file, scanConflictLines(body, 1));
    const router = IdeUrlRouter.instance();
    router.register(new IdeConflictUrlHandler());
    try {
      const out = await executeInternalUrlWrite('conflict://1', '[w.ts#CD34]\n@ours', {
        enabled: true,
        context: { session: { threadId: 't-w' } } as ResolveContext,
        writeContext: { session: { threadId: 't-w' } } as WriteContext,
        requestApproval: async () => true,
      });
      expect(out).toContain('Resolved conflict #1');
      // info 快照头是展示产物：verbatim 载荷不走派发层剥离，由 handler 内部剥掉
      expect(fs.readFileSync(file, 'utf-8')).toBe('o');
    } finally {
      router.unregister('conflict');
    }
  });

  it('注册后 completionSchemes 不含 conflict（无 complete）', () => {
    buildIdeXdevRuntime({ read: { description: 'x', execute: async () => 'ok' } }, { threadId: 't-reg' });
    expect(IdeUrlRouter.instance().completionSchemes()).not.toContain('conflict');
  });
});
