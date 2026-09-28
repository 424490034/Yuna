import { clearDiffEditorRegistry, getDiffEditorInstance, registerDiffEditorInstance, unregisterDiffEditorInstance } from '../diffEditorRegistry';
import type { editor as MonacoEditorNS } from 'monaco-editor';

/** 伪造 diff 编辑器实例（注册表仅按引用存取，无需真实 monaco） */
const mkDiffEditor = (): MonacoEditorNS.IStandaloneDiffEditor => ({}) as MonacoEditorNS.IStandaloneDiffEditor;

describe('diffEditorRegistry', () => {
	beforeEach(() => {
		clearDiffEditorRegistry();
	});

	it('登记后可按组 id 取回实例', () => {
		const ed = mkDiffEditor();
		registerDiffEditorInstance('g1', ed);
		expect(getDiffEditorInstance('g1')).toBe(ed);
	});

	it('重复登记覆盖同组旧实例', () => {
		const a = mkDiffEditor();
		const b = mkDiffEditor();
		registerDiffEditorInstance('g1', a);
		registerDiffEditorInstance('g1', b);
		expect(getDiffEditorInstance('g1')).toBe(b);
	});

	it('未登记组返回 null', () => {
		expect(getDiffEditorInstance('gx')).toBeNull();
	});

	it('注销后返回 null（重复注销静默）', () => {
		const ed = mkDiffEditor();
		registerDiffEditorInstance('g1', ed);
		unregisterDiffEditorInstance('g1');
		unregisterDiffEditorInstance('g1');
		expect(getDiffEditorInstance('g1')).toBeNull();
	});

	it('多组实例互不干扰', () => {
		const a = mkDiffEditor();
		const b = mkDiffEditor();
		registerDiffEditorInstance('g1', a);
		registerDiffEditorInstance('g2', b);
		expect(getDiffEditorInstance('g1')).toBe(a);
		expect(getDiffEditorInstance('g2')).toBe(b);
	});
});
