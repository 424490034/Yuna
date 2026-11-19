/**
 * @jest-environment node
 */
// info Frame 枚举映射测试：id/name/url/parentId 与 frame 级脚本执行边界

import {
  executeInBrowserFrame,
  findBrowserFrame,
  listBrowserFrames,
  type BrowserFrameLike,
} from '../browserFrameTree';

/** 构造帧树节点 */
function makeFrame(
  id: number,
  name: string,
  url: string,
  parent: BrowserFrameLike | null,
  execute?: (code: string, userGesture?: boolean) => Promise<unknown>,
): BrowserFrameLike {
  return {
    frameTreeNodeId: id,
    name,
    url,
    parent,
    framesInSubtree: [],
    executeJavaScript: execute ?? (async () => ({ ok: true })),
  };
}

/** 构造包含主帧/子帧/孙帧的树 */
function makeTree(): {
  main: BrowserFrameLike;
  child: BrowserFrameLike;
  grand: BrowserFrameLike;
} {
  const main = makeFrame(1, '', 'https://example.com/', null);
  const child = makeFrame(2, 'embed', 'https://embed.test/', main);
  const grand = makeFrame(3, 'inner', 'https://inner.test/', child);
  main.framesInSubtree = [main, child, grand];
  child.framesInSubtree = [child, grand];
  grand.framesInSubtree = [grand];
  return { main, child, grand };
}

describe('browserFrameTree', () => {
  it('枚举帧树并映射 parentId', () => {
    const { main } = makeTree();
    expect(listBrowserFrames(main)).toEqual([
      { id: '1', name: '', url: 'https://example.com/', parentId: null },
      { id: '2', name: 'embed', url: 'https://embed.test/', parentId: '1' },
      { id: '3', name: 'inner', url: 'https://inner.test/', parentId: '2' },
    ]);
  });

  it('去重重复出现的帧', () => {
    const { main } = makeTree();
    main.framesInSubtree = [main, main];
    expect(listBrowserFrames(main)).toHaveLength(1);
  });

  it('按 id 查找帧，缺失返回 null', () => {
    const { main } = makeTree();
    expect(findBrowserFrame(main, '3')?.name).toBe('inner');
    expect(findBrowserFrame(main, '404')).toBeNull();
    expect(findBrowserFrame(main, '')).toBeNull();
  });

  it('在指定 frame 内执行脚本', async () => {
    const execute = jest.fn(async () => ({ ok: true, frame: 'inner' }));
    const main = makeFrame(1, '', 'https://example.com/', null);
    const child = makeFrame(2, 'embed', 'https://embed.test/', main);
    const grand = makeFrame(
      3,
      'inner',
      'https://inner.test/',
      child,
      execute,
    );
    main.framesInSubtree = [main, child, grand];
    await expect(executeInBrowserFrame(main, '3', '1 + 1')).resolves.toEqual({
      ok: true,
      frame: 'inner',
    });
    expect(execute).toHaveBeenCalledWith('1 + 1', true);
  });

  it('frame 不存在时抛出明确错误而不是回退主帧', async () => {
    const { main } = makeTree();
    await expect(executeInBrowserFrame(main, '404', '1')).rejects.toThrow(
      'frame-not-found: no frame with id 404',
    );
  });

  it('空白页上的旧 frame id 报陈旧空白帧树并给出恢复路径', async () => {
    const main = makeFrame(1, '', 'about:blank', null);
    main.framesInSubtree = [main];
    await expect(executeInBrowserFrame(main, 'old-frame', '1')).rejects.toThrow(
      /frame-tree-stale-blank: .*reload or navigate/,
    );
  });
});
