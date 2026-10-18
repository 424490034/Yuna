import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeMemoryUrlHandler, setMemoryUrlProvider } from './ideMemoryUrlCore';
import type { InternalUrl, ResolveContext } from './ideUrlRouterTypes';

/** 最小 InternalUrl 桩 */
function makeUrl(host: string, pathPart = ''): InternalUrl {
  return {
    rawHost: host,
    hostname: host,
    href: `memory://${host}${pathPart}`,
    rawPathname: pathPart || undefined,
  } as unknown as InternalUrl;
}

describe('IdeMemoryUrlHandler 多后端寻址', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-memory-url-'));
  });

  afterEach(() => {
    setMemoryUrlProvider(undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('非 local 后端读 memory://root 拒绝', async () => {
    setMemoryUrlProvider({ backendId: () => 'mnemopi' });
    const handler = new IdeMemoryUrlHandler();
    await expect(handler.resolve(makeUrl('root'), { cwd: dir } as ResolveContext)).rejects.toThrow();
  });

  it('mnemopi <id> scoped 命中', async () => {
    setMemoryUrlProvider({
      backendId: () => 'mnemopi',
      findById: async (_cwd, id) => (id === 'rec-1' ? '记忆正文' : undefined),
    });
    const handler = new IdeMemoryUrlHandler();
    const resource = await handler.resolve(makeUrl('rec-1'), { cwd: dir } as ResolveContext);
    expect(resource.content).toBe('记忆正文');
  });

  it('hindsight 返回纠正指引', async () => {
    setMemoryUrlProvider({ backendId: () => 'hindsight' });
    const handler = new IdeMemoryUrlHandler();
    await expect(handler.resolve(makeUrl('rec-1'), { cwd: dir } as ResolveContext)).rejects.toThrow(/hindsight/);
  });

  it('complete 列 mnemopi id 候选', async () => {
    setMemoryUrlProvider({
      backendId: () => 'mnemopi',
      listIds: async () => ['a', 'b'],
    });
    const handler = new IdeMemoryUrlHandler();
    const options = await handler.complete(undefined, { cwd: dir } as ResolveContext);
    expect(options.map((o) => o.value).sort()).toEqual(['a', 'b']);
  });

  it('local 默认：memory://root/<path> 读文件', async () => {
    const memRoot = path.join(dir, '.yuna', 'memory');
    fs.mkdirSync(memRoot, { recursive: true });
    fs.writeFileSync(path.join(memRoot, 'note.md'), 'local 记忆', 'utf-8');
    const handler = new IdeMemoryUrlHandler();
    const resource = await handler.resolve(makeUrl('root', '/note.md'), { cwd: dir } as ResolveContext);
    expect(resource.content).toBe('local 记忆');
  });
});
