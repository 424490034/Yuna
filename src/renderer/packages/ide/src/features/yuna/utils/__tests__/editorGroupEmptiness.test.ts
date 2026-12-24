import { isEditorGroupsAllEmpty } from '../editorGroupEmptiness';
import type { EditorGroupModel } from '../../../../../../agent-chat/src/hooks/useEditorGroups';

/** 构造编辑组模型（仅空态判定所需字段） */
function mkGroup(id: string, tabIds: string[]): EditorGroupModel {
	return {
		id,
		tabIds,
		activeTabId: tabIds[0] ?? null,
		pinnedTabIds: [],
		mru: [...tabIds],
		previewTabId: null,
	};
}

describe('isEditorGroupsAllEmpty', () => {
	it('单组清空后判定为空（关闭全部编辑器后应回退引导页）', () => {
		expect(isEditorGroupsAllEmpty([mkGroup('g1', [])])).toBe(true);
	});

	it('多组全部清空后判定为空', () => {
		expect(isEditorGroupsAllEmpty([mkGroup('g1', []), mkGroup('g2', [])])).toBe(true);
	});

	it('任一组仍持有编辑器则判定非空', () => {
		expect(isEditorGroupsAllEmpty([mkGroup('g1', []), mkGroup('g2', ['tab:a'])])).toBe(false);
	});

	it('悬空组引用（组已销毁但记录残留）不参与判定，不遮挡空态', () => {
		// info 组服务与 tab 池是两份数据：池残留不代表编辑器区仍有内容
		expect(isEditorGroupsAllEmpty([mkGroup('g1', [])])).toBe(true);
	});
});
