import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeConflictUrlHandler } from './ideConflictUrlCore';
import { scanConflictLines } from './ideConflictDetectCore';
import { clearConflictHistoriesForTests, getConflictHistory } from './ideConflictHistoryCore';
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
      selectors: 'none',
      immutable: false,
      write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: expect.any(Function) },
    });
    expect((handler as ProtocolHandler).promptDoc).toBeUndefined();
    expect(handler.spec.write?.tier(makeUrl('conflict://1'), undefined, undefined)).toBe('write');
  });

  it('resolve 走 rawHref 渲染登记块', async () => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    getConflictHistory('t1').register(file, scanConflictLines(fs.readFileSync(file, 'utf-8').split('\n'), 1));
    const handler = new IdeConflictUrlHandler();
    const resource = await handler.resolve(makeUrl('conflict://1'), { session: { threadId: 't1' } } as ResolveContext);
    expect(resource.content).toContain('<<<<<<< H');
    expect(resource.sourcePath).toBe(file);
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

  it('注册后 completionSchemes 不含 conflict（无 complete）', () => {
    buildIdeXdevRuntime({ read: { description: 'x', execute: async () => 'ok' } }, { threadId: 't-reg' });
    expect(IdeUrlRouter.instance().completionSchemes()).not.toContain('conflict');
  });
});
