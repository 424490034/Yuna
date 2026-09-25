/** monacoModelRegistry：按 (groupId, tabId) 存取编辑器视图态；model 本体由
 * @monaco-editor/react 按 path 复用，此处仅管理每组独立的 viewState（滚动/光标/折叠）。 */

/** 视图态存储：键 = `${groupId}::${tabId}` */
const viewStateMap = new Map<string, unknown>();

/** 构造存储键（组 id + tab id 复合键，双冒号分隔） */
function keyOf(groupId: string, tabId: string): string {
	return groupId + '::' + tabId;
}

/** 保存某组某 tab 的视图态（覆盖写） */
export function saveEditorViewState(groupId: string, tabId: string, state: unknown): void {
	viewStateMap.set(keyOf(groupId, tabId), state);
}

/** 取出某组某 tab 的视图态（一次性：取出即删除） */
export function takeEditorViewState(groupId: string, tabId: string): unknown | undefined {
	const k = keyOf(groupId, tabId);
	const state = viewStateMap.get(k);
	viewStateMap.delete(k);
	return state;
}

/** 关闭 tab：清除该 tab 在全部组的视图态 */
export function clearEditorViewStatesForTab(tabId: string): void {
	const suffix = '::' + tabId;
	for (const key of Array.from(viewStateMap.keys())) {
		if (key.endsWith(suffix)) {
			viewStateMap.delete(key);
		}
	}
}

/** 关闭组：清除该组全部视图态（其他组保留） */
export function clearEditorViewStatesForGroup(groupId: string): void {
	const prefix = groupId + '::';
	for (const key of Array.from(viewStateMap.keys())) {
		if (key.startsWith(prefix)) {
			viewStateMap.delete(key);
		}
	}
}
