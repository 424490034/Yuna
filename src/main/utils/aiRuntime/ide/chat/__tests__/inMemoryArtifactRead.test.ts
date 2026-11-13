// info artifact:// 内存产物读取链路单测：定位回退、选择器切分、文件优先级与补全合并

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeArtifactUrlHandler } from '../ideArtifactUrlCore';
import { executeInternalUrlRead } from '../ideUrlDispatch';
import { parseInternalUrl } from '../ideUrlParseCore';
import { IdeUrlRouter } from '../ideUrlRouterCore';
import type { ResolveContext } from '../ideUrlRouterTypes';
import { ARTIFACT_TRUNCATED_NOTICE } from '../artifactOverflowCore';
import { createInMemoryShellSpillWriter } from '../inMemoryArtifactSpill';
import { inMemoryArtifactStore, type InMemoryArtifactEntry } from '../inMemoryArtifactStore';
import { registerArtifactsDir, resetRegisteredArtifactDirsForTests } from '../../registry/registryHelpersCore';

/** 构造内存产物条目 */
function makeEntry(content: string): InMemoryArtifactEntry {
  return {
    content,
    bytes: Buffer.byteLength(content, 'utf8'),
    truncated: false,
    elidedBytes: 0,
  };
}

describe('artifact:// 内存产物读取', () => {
  const handler = new IdeArtifactUrlHandler();
  const sessionId = 'thread-mem-artifact';

  beforeEach(() => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(handler);
    inMemoryArtifactStore.clearSession(sessionId);
  });

  afterEach(() => {
    inMemoryArtifactStore.clearSession(sessionId);
    resetRegisteredArtifactDirsForTests();
  });

  it('locate 返回 null 交由 resolve 读取，选择器在读取层切分', async () => {
    inMemoryArtifactStore.save({
      sessionId,
      id: '1',
      entry: makeEntry('line-1\nline-2\nline-3'),
    });
    const context: ResolveContext = { sessionId };

    expect(await handler.locate(parseInternalUrl('artifact://1'), context)).toBeNull();
    const resource = await handler.resolve(parseInternalUrl('artifact://1'), context);
    expect(resource.content).toBe('line-1\nline-2\nline-3');
    expect(await executeInternalUrlRead('artifact://1:raw:2-2', { context })).toBe('line-2');
  });

  it('内存产物优先于同编号的登记表文件', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-mem-artifact-'));
    const cancel = registerArtifactsDir(root);
    try {
      await fs.mkdir(path.join(root, 'shell-output'), { recursive: true });
      await fs.writeFile(path.join(root, 'shell-output', '1.shell.log'), 'FOREIGN OUTPUT', 'utf8');
      inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry('LOCAL OUTPUT') });

      const output = await executeInternalUrlRead('artifact://1', { context: { sessionId } });

      expect(output).toBe('LOCAL OUTPUT');
    } finally {
      cancel();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('调用方固定产物目录存在时以文件为准', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-mem-artifact-pin-'));
    try {
      await fs.mkdir(path.join(root, 'shell-output'), { recursive: true });
      await fs.writeFile(path.join(root, 'shell-output', '1.shell.log'), 'FILE OUTPUT', 'utf8');
      inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry('LOCAL OUTPUT') });

      const output = await executeInternalUrlRead('artifact://1', {
        context: {
          sessionId,
          localProtocolOptions: { sessionId, artifactsDir: root },
        },
      });

      expect(output).toBe('FILE OUTPUT');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('补全候选合并内存编号', async () => {
    inMemoryArtifactStore.save({ sessionId, id: '2', entry: makeEntry('alpha') });

    const completions = await handler.complete(undefined, { sessionId });

    expect(completions.map((entry) => entry.value)).toEqual(['2']);
  });

  it('无 sessionId 时不读取内存产物', async () => {
    inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry('alpha') });

    await expect(handler.resolve(parseInternalUrl('artifact://1'), {})).rejects.toThrow(/No session/);
  });

  it('空产物按空文本读取且不报错', async () => {
    inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry('') });
    const context: ResolveContext = { sessionId };

    const resource = await handler.resolve(parseInternalUrl('artifact://1'), context);

    expect(resource.content).toBe('');
    expect(resource.size).toBe(0);
    expect(await executeInternalUrlRead('artifact://1', { context })).toBe('');
  });

  it('超大内存产物带截断标记且读取字节不超过上限', async () => {
    const capping = { maxBytes: 240, headBytes: 60 };
    const writer = createInMemoryShellSpillWriter({
      sessionId,
      thresholdBytes: 10,
      capping,
    });
    writer.append(Buffer.from('HEAD'.repeat(100) + 'TAIL'.repeat(1000), 'utf8'));
    const result = writer.finalize();
    const context: ResolveContext = { sessionId };

    const resource = await handler.resolve(parseInternalUrl(result.logRelPath), context);

    expect(resource.content).toContain(ARTIFACT_TRUNCATED_NOTICE);
    expect(resource.size).toBe(Buffer.byteLength(resource.content, 'utf8'));
    expect(resource.size).toBeLessThanOrEqual(capping.maxBytes);
    expect(await executeInternalUrlRead(result.logRelPath, { context })).toContain(
      ARTIFACT_TRUNCATED_NOTICE,
    );
  });

  it('重复读取同一内存产物结果一致且条目保留', async () => {
    inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry('alpha\nbeta\ngamma') });
    const context: ResolveContext = { sessionId };

    const first = await executeInternalUrlRead('artifact://1:raw:2-3', { context });
    const second = await executeInternalUrlRead('artifact://1:raw:2-3', { context });

    expect(first).toBe('beta\ngamma');
    expect(second).toBe(first);
    expect(inMemoryArtifactStore.get(sessionId, '1')?.content).toBe('alpha\nbeta\ngamma');
  });

  it('并发读取同一内存产物互不干扰', async () => {
    const lines = Array.from({ length: 8 }, (_, index) => `line-${index + 1}`);
    inMemoryArtifactStore.save({ sessionId, id: '1', entry: makeEntry(lines.join('\n')) });
    const context: ResolveContext = { sessionId };

    const outputs = await Promise.all(
      lines.map((_, index) =>
        executeInternalUrlRead(`artifact://1:raw:${index + 1}-${index + 1}`, { context }),
      ),
    );

    expect(outputs).toEqual(lines);
  });
});
