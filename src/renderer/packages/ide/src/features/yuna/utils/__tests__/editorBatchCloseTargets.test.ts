import {
  pickCloseAllTargets,
  pickCloseOthersTargets,
  pickCloseSavedTargets,
  pickCloseToTheRightTargets,
  pickCloseUnmodifiedTargets,
} from '../editorBatchCloseTargets';
import type { EditorGroupModel } from '../../../../../../agent-chat/src/hooks/useEditorGroups';

/** 构造编辑组模型 */
function mkGroup(tabIds: string[], pinnedTabIds: string[] = []): EditorGroupModel {
  return {
    id: 'g1',
    tabIds,
    activeTabId: tabIds[0] ?? null,
    pinnedTabIds,
    mru: [...tabIds],
    previewTabId: null,
  };
}

describe('pickCloseOthersTargets', () => {
  it('关闭锚点之外的全部，锚点与 pinned 保留', () => {
    const g = mkGroup(['tab:a', 'tab:b', 'tab:c'], ['tab:c']);
    expect(pickCloseOthersTargets(g, 'tab:b')).toEqual(['tab:a']);
  });

  it('单编辑器组返回空目标（不产生无谓关闭）', () => {
    expect(pickCloseOthersTargets(mkGroup(['tab:a']), 'tab:a')).toEqual([]);
  });
});

describe('pickCloseToTheRightTargets', () => {
  it('仅关闭锚点右侧，锚点左侧与 pinned 保留', () => {
    const g = mkGroup(['tab:a', 'tab:b', 'tab:c', 'tab:d'], ['tab:c']);
    expect(pickCloseToTheRightTargets(g, 'tab:b')).toEqual(['tab:d']);
  });

  it('锚点为组内最后一个时返回空目标', () => {
    expect(pickCloseToTheRightTargets(mkGroup(['tab:a', 'tab:b']), 'tab:b')).toEqual([]);
  });
});

describe('pickCloseAllTargets', () => {
  it('关闭全部非 pinned 编辑器', () => {
    const g = mkGroup(['tab:a', 'tab:b'], ['tab:a']);
    expect(pickCloseAllTargets(g)).toEqual(['tab:b']);
  });

  it('无 pinned 时返回组内全部编辑器', () => {
    expect(pickCloseAllTargets(mkGroup(['tab:a', 'tab:b']))).toEqual(['tab:a', 'tab:b']);
  });
});

describe('pickCloseSavedTargets', () => {
  it('仅关闭干净编辑器，脏与 pinned 保留', () => {
    const g = mkGroup(['tab:a', 'tab:b', 'tab:c'], ['tab:c']);
    const isDirty = (id: string) => id === 'tab:b';
    expect(pickCloseSavedTargets(g, isDirty)).toEqual(['tab:a']);
  });
});

describe('pickCloseUnmodifiedTargets', () => {
  it('仅关闭干净编辑器，pinned 不豁免', () => {
    const g = mkGroup(['tab:a', 'tab:b'], ['tab:a']);
    const isDirty = () => false;
    expect(pickCloseUnmodifiedTargets(g, isDirty)).toEqual(['tab:a', 'tab:b']);
  });

  it('脏编辑器保留', () => {
    const g = mkGroup(['tab:a', 'tab:b']);
    const isDirty = (id: string) => id === 'tab:a';
    expect(pickCloseUnmodifiedTargets(g, isDirty)).toEqual(['tab:b']);
  });
});
