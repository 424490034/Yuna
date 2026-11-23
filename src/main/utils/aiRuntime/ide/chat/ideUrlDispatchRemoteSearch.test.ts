/**
 * URL 作用域远端搜索派发测试：单条远端命令优先，null 回退 enumerate。
 */
import { IdeUrlRouter } from './ideUrlRouterCore';
import { searchInternalUrlScope } from './ideUrlDispatch';
import type {
  InternalResource,
  InternalUrl,
  ProtocolHandler,
  ResolveContext,
  SchemeSpec,
  UrlRemoteSearchQuery,
  UrlRemoteSearchResult,
} from './ideUrlRouterTypes';

/** 远端搜索结果桩 */
interface FakeSearchConfig {
  /** searchRemote 返回值（null 走 enumerate） */
  remote: UrlRemoteSearchResult | null;
  /** enumerate 叶子 */
  leaves?: Array<{ url: string; content: string }>;
}

/** 构造远端 handler（记录调用次数） */
function createHandler(config: FakeSearchConfig): ProtocolHandler & { calls: string[] } {
  const calls: string[] = [];
  const spec: SchemeSpec = {
    backing: 'remote',
    selectors: 'lines',
    immutable: false,
    readTier: 'exec',
  };
  return {
    scheme: 'sshx',
    spec,
    calls,
    async resolve(): Promise<InternalResource> {
      return { url: 'sshx://host/x', content: '', contentType: 'text/plain', size: 0, immutable: true };
    },
    async searchRemote(
      _url: InternalUrl,
      _query: UrlRemoteSearchQuery,
      _context?: ResolveContext,
    ): Promise<UrlRemoteSearchResult | null> {
      calls.push('searchRemote');
      return config.remote;
    },
    async enumerate(): Promise<Array<{ url: string; content: string }>> {
      calls.push('enumerate');
      return config.leaves ?? [];
    },
  };
}

describe('URL 作用域远端搜索派发', () => {
  afterEach(() => {
    IdeUrlRouter.resetForTests();
  });

  it('grep：有查询时走单条远端结果并渲染 URL + 命中行', async () => {
    IdeUrlRouter.resetForTests();
    const handler = createHandler({
      remote: {
        hits: [{ url: 'sshx://host/a.ts', content: '3:needle' }],
        scanned: 1,
        truncated: false,
      },
    });
    IdeUrlRouter.instance().register(handler);
    const output = await searchInternalUrlScope(
      'sshx://host/dir',
      (_url, content) => content.includes('needle'),
      { searchQuery: { kind: 'grep', pattern: 'needle' } },
    );
    expect(output).toBe('sshx://host/a.ts\n3:needle');
    expect(handler.calls).toEqual(['searchRemote']);
  });

  it('glob：远端候选由调用方通配匹配过滤', async () => {
    IdeUrlRouter.resetForTests();
    const handler = createHandler({
      remote: {
        hits: [
          { url: 'sshx://host/a.ts', content: '' },
          { url: 'sshx://host/b.md', content: '' },
        ],
        scanned: 2,
        truncated: false,
      },
    });
    IdeUrlRouter.instance().register(handler);
    const output = await searchInternalUrlScope(
      'sshx://host',
      (url) => url.endsWith('.ts'),
      { searchQuery: { kind: 'glob', pattern: '**/*.ts' } },
    );
    expect(output).toContain('sshx://host/a.ts');
    expect(output).not.toContain('b.md');
    expect(output).toContain('[glob: 1 files]');
  });

  it('远端不可用时回退 enumerate 并按内容匹配', async () => {
    IdeUrlRouter.resetForTests();
    const handler = createHandler({
      remote: null,
      leaves: [{ url: 'sshx://host/a.ts', content: 'needle here' }],
    });
    IdeUrlRouter.instance().register(handler);
    const output = await searchInternalUrlScope(
      'sshx://host/dir',
      (_url, content) => content.includes('needle'),
      { searchQuery: { kind: 'grep', pattern: 'needle' } },
    );
    expect(output).toContain('sshx://host/a.ts');
    expect(handler.calls).toEqual(['searchRemote', 'enumerate']);
  });
});
