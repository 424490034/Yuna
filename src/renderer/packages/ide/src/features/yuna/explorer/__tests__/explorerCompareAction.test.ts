/**
 * explorerCompareAction 单测 — 比较动作打开链路：
 * 双文件读取、diff 状态注入（A=original / B=modifiedContent）、tab 打开透传参数。
 */

import { createExplorerCompareAction, type ExplorerCompareActionDeps } from '../../../../../../agent-chat/src/hooks/explorerCompareAction';
import type { EditorInlineDiffState } from '../../../../../../agent-chat/src/hooks/useEditorTabs';

/** diff 状态写入桩（捕获 updater 执行结果） */
function makeDeps(overrides: Partial<ExplorerCompareActionDeps> = {}): ExplorerCompareActionDeps & {
  diffState: Record<string, EditorInlineDiffState>;
  openedTabs: Array<{ rel: string; opts?: { rootKey?: string; preserveInlineDiff?: boolean; modifiedContent?: string } }>;
} {
  const diffState: Record<string, EditorInlineDiffState> = {};
  const openedTabs: Array<{ rel: string; opts?: { rootKey?: string; preserveInlineDiff?: boolean; modifiedContent?: string } }> = [];
  return {
    diffState,
    openedTabs,
    shell: {
      invoke: jest.fn((channel: string, ...args: unknown[]) => {
        if (channel !== 'fs:readFile') {
          return Promise.resolve({ ok: false });
        }
        return Promise.resolve({ ok: true, content: args[0] === 'a.ts' ? 'A-content' : 'B-content' });
      }),
    },
    setEditorInlineDiffByPath: (updater) => {
      Object.assign(diffState, updater(diffState));
    },
    openFileInTab: (rel, _line, _endLine, opts) => {
      openedTabs.push({ rel, opts });
    },
    ...overrides,
  };
}

describe('createExplorerCompareAction', () => {
  it('读取两文件并注入只读 diff 状态（A=original，B=modifiedContent）', async () => {
    const deps = makeDeps();
    const action = createExplorerCompareAction(deps);
    await action({ relPath: 'a.ts', rootKey: 'main' }, { relPath: 'b.ts', rootKey: 'main' });
    expect(deps.diffState['b.ts']).toEqual({
      filePath: 'b.ts',
      originalContent: 'A-content',
      diff: '',
      reviewMode: 'readonly',
      modifiedContent: 'B-content',
    });
  });

  it('经 preserveInlineDiff + modifiedContent 打开 diff tab', async () => {
    const deps = makeDeps();
    const action = createExplorerCompareAction(deps);
    await action({ relPath: 'a.ts', rootKey: 'main' }, { relPath: 'b.ts', rootKey: 'main' });
    expect(deps.openedTabs).toHaveLength(1);
    expect(deps.openedTabs[0].rel).toBe('b.ts');
    expect(deps.openedTabs[0].opts?.preserveInlineDiff).toBe(true);
    expect(deps.openedTabs[0].opts?.modifiedContent).toBe('B-content');
  });

  it('读取失败回落空串（占位语义与 git diff 一致）不抛错', async () => {
    const deps = makeDeps({
      shell: {
        invoke: jest.fn(() => Promise.resolve({ ok: false, error: 'binary-file' })),
      },
    });
    const action = createExplorerCompareAction(deps);
    await expect(action({ relPath: 'a.ts', rootKey: 'main' }, { relPath: 'b.ts', rootKey: 'main' })).resolves.toBeUndefined();
    expect(deps.diffState['b.ts'].originalContent).toBe('');
    expect(deps.diffState['b.ts'].modifiedContent).toBe('');
  });

  it('参考根打开时透传 rootKey；主根不传（走缺省路由）', async () => {
    const deps = makeDeps();
    const action = createExplorerCompareAction(deps);
    await action({ relPath: 'a.ts', rootKey: 'ref-x' }, { relPath: 'b.ts', rootKey: 'ref-x' });
    expect(deps.openedTabs[0].opts?.rootKey).toBe('ref-x');
    await action({ relPath: 'a.ts', rootKey: 'main' }, { relPath: 'b.ts', rootKey: 'main' });
    expect(deps.openedTabs[1].opts?.rootKey).toBeUndefined();
  });
});
