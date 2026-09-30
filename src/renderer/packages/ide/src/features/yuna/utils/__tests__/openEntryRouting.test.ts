import { isEditorOpenEntryLayout } from '../openEntryRouting';

/** 打开入口布局分流：editor 布局按新开独立窗口语义 */
describe('isEditorOpenEntryLayout', () => {
	/** editor 布局返回 true */
	it('editor 布局返回 true', () => {
		expect(isEditorOpenEntryLayout('editor')).toBe(true);
	});

	/** agent 布局返回 false */
	it('agent 布局返回 false', () => {
		expect(isEditorOpenEntryLayout('agent')).toBe(false);
	});
});
