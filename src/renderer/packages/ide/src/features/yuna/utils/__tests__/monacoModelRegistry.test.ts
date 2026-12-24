import {
	clearEditorViewStatesForGroup,
	clearEditorViewStatesForTab,
	saveEditorViewState,
	takeEditorViewState,
} from '../../../../../../agent-chat/src/utils/monacoModelRegistry';

describe('monacoModelRegistry', () => {
	it('save 后 take 取出同值且一次性（二次取为 undefined）', () => {
		saveEditorViewState('g1', 'tab:a', { cursor: 1 });
		expect(takeEditorViewState('g1', 'tab:a')).toEqual({ cursor: 1 });
		expect(takeEditorViewState('g1', 'tab:a')).toBeUndefined();
	});

	it('同 tab 不同组视图态互相隔离', () => {
		saveEditorViewState('g1', 'tab:a', { scroll: 10 });
		saveEditorViewState('g2', 'tab:a', { scroll: 99 });
		expect(takeEditorViewState('g1', 'tab:a')).toEqual({ scroll: 10 });
		expect(takeEditorViewState('g2', 'tab:a')).toEqual({ scroll: 99 });
	});

	it('clearEditorViewStatesForTab 清除该 tab 全部组视图态', () => {
		saveEditorViewState('g1', 'tab:a', { x: 1 });
		saveEditorViewState('g2', 'tab:a', { x: 2 });
		clearEditorViewStatesForTab('tab:a');
		expect(takeEditorViewState('g1', 'tab:a')).toBeUndefined();
		expect(takeEditorViewState('g2', 'tab:a')).toBeUndefined();
	});

	it('clearEditorViewStatesForGroup 清除该组全部视图态（其他组保留）', () => {
		saveEditorViewState('g1', 'tab:a', { x: 1 });
		saveEditorViewState('g1', 'tab:b', { x: 2 });
		saveEditorViewState('g2', 'tab:a', { x: 3 });
		clearEditorViewStatesForGroup('g1');
		expect(takeEditorViewState('g1', 'tab:a')).toBeUndefined();
		expect(takeEditorViewState('g1', 'tab:b')).toBeUndefined();
		expect(takeEditorViewState('g2', 'tab:a')).toEqual({ x: 3 });
	});
});
