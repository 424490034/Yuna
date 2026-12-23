/**
 * editor 终端 pane 树持久化测试：按工作区根分键、窗口分桶隔离且不回落到其他窗口条目。
 */
import {
  editorTerminalPaneTreeStorageKey,
  loadEditorTerminalPaneTree,
  saveEditorTerminalPaneTree,
} from '../editorTerminalStorage';
import {
  readLocal,
  resetLocalStoreForTests,
  writeLocal,
} from '../../../../../../../../agent-chat/src/utils/localStore';
import { serializePaneTree, type TerminalPaneTree } from '../../../terminalShared/terminalSplitLayout';

/** 构造单叶 pane 树 */
function makeTree(leafId: string, sessionId: string): TerminalPaneTree {
  return {
    kind: 'leaf',
    id: leafId,
    sessions: [sessionId],
    activeIndex: 0,
  };
}

describe('editorTerminalStorage', () => {
  beforeEach(() => {
    resetLocalStoreForTests();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    resetLocalStoreForTests();
  });

  it('工作区根规范化后生成同一存储键，空工作区返回 null', () => {
    const a = editorTerminalPaneTreeStorageKey(' D:\\Proj\\App\\ ');
    const b = editorTerminalPaneTreeStorageKey('d:/proj/app');
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(a).toContain('d:/proj/app');
    expect(editorTerminalPaneTreeStorageKey(null)).toBeNull();
    expect(editorTerminalPaneTreeStorageKey('   ')).toBeNull();
    expect(editorTerminalPaneTreeStorageKey(undefined)).toBeNull();
  });

  it('按窗口分桶读写：当前窗口无条目返回 null，不回落其他窗口', () => {
    const tree = makeTree('pane-a', 's-a');
    saveEditorTerminalPaneTree({ workspace: 'D:/proj/a', tree, windowId: 'win-a', mtime: 1 });

    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')).toEqual(tree);
    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-b')).toBeNull();
    // 无窗口参数时按 URL 中的 yunaWinId 定位桶
    window.history.replaceState({}, '', '/?yunaWinId=win-b');
    expect(loadEditorTerminalPaneTree('D:/proj/a')).toBeNull();
  });

  it('写入保留其他窗口条目，互不覆盖', () => {
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('pane-a', 's-a'),
      windowId: 'win-a',
      mtime: 1,
    });
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('pane-b', 's-b'),
      windowId: 'win-b',
      mtime: 2,
    });

    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')?.id).toBe('pane-a');
    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-b')?.id).toBe('pane-b');
  });

  it('空树写入 null 墓碑，读取返回 null 且不再恢复旧树', () => {
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('pane-a', 's-a'),
      windowId: 'win-a',
      mtime: 1,
    });
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: null,
      windowId: 'win-a',
      mtime: 2,
    });

    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')).toBeNull();
    const raw = readLocal(editorTerminalPaneTreeStorageKey('D:/proj/a') ?? '');
    const parsed = JSON.parse(String(raw)) as {
      windows: Record<string, { value: string | null }>;
    };
    expect(parsed.windows['win-a']?.value).toBeNull();
  });

  it('无工作区或非法数据时跳过写入并安全返回 null', () => {
    saveEditorTerminalPaneTree({ workspace: null, tree: makeTree('pane-a', 's-a') });
    expect(loadEditorTerminalPaneTree(null)).toBeNull();

    const key = editorTerminalPaneTreeStorageKey('D:/proj/a') ?? '';
    writeLocal(key, 'not-valid-json');
    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')).toBeNull();
  });

  it('默认窗口 id 读取 URL query，并在保存时写入对应桶', () => {
    window.history.replaceState({}, '', '/?yunaWinId=win-query');
    const tree = makeTree('pane-q', 's-q');
    saveEditorTerminalPaneTree({ workspace: 'D:/proj/q', tree });

    expect(loadEditorTerminalPaneTree('D:/proj/q')).toEqual(tree);
    expect(loadEditorTerminalPaneTree('D:/proj/q', 'win-other')).toBeNull();
  });

  it('不同工作区根使用不同键，互不影响', () => {
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('pane-a', 's-a'),
      windowId: 'win-a',
    });
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/b',
      tree: makeTree('pane-b', 's-b'),
      windowId: 'win-a',
    });

    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')?.id).toBe('pane-a');
    expect(loadEditorTerminalPaneTree('D:/proj/b', 'win-a')?.id).toBe('pane-b');
    expect(editorTerminalPaneTreeStorageKey('D:/proj/a')).not.toBe(
      editorTerminalPaneTreeStorageKey('D:/proj/b'),
    );
  });

  it('序列化往返保持一致并保留叶子 id', () => {
    const tree = makeTree('pane-roundtrip', 'session-1');
    expect(serializePaneTree(tree)).toContain('pane-roundtrip');
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree,
      windowId: 'win-a',
    });
    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')).toEqual(tree);
  });

  it('与 editorLayoutStorage 共存且不依赖其数据格式', () => {
    const key = editorTerminalPaneTreeStorageKey('D:/proj/a') ?? '';
    writeLocal(key, 'legacy-raw-value');
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('pane-a', 's-a'),
      windowId: 'win-a',
    });
    // 其它键写入不影响终端 pane 树键
    writeLocal('yuna:editor-layout-v1:d:/proj/a', JSON.stringify({ version: 1 }));
    expect(loadEditorTerminalPaneTree('D:/proj/a', 'win-a')?.id).toBe('pane-a');
  });
});
