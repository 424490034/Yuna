import {
	EDITOR_SETTINGS_REV,
	defaultEditorSettings,
	migrateEditorSettingsOnLoad,
} from '../EditorSettingsPanel';

describe('migrateEditorSettingsOnLoad', () => {
	it('无历史数据时返回默认设置并携带当前修订号', () => {
		const next = migrateEditorSettingsOnLoad(undefined);
		expect(next).toEqual(defaultEditorSettings());
		expect(next.settingsRev).toBe(EDITOR_SETTINGS_REV);
		expect(next.closeEmptyGroups).toBe(true);
	});

	it('修订号 1 时代持久化的 false 迁移为 true（死开关遗留并非用户真实选择）', () => {
		const next = migrateEditorSettingsOnLoad({ closeEmptyGroups: false, tabSize: 2 });
		expect(next.closeEmptyGroups).toBe(true);
		expect(next.tabSize).toBe(2);
		expect(next.settingsRev).toBe(EDITOR_SETTINGS_REV);
	});

	it('迁移完成后（修订号已升级）的 false 受用户手改尊重保持 false', () => {
		const next = migrateEditorSettingsOnLoad({
			closeEmptyGroups: false,
			settingsRev: EDITOR_SETTINGS_REV,
		});
		expect(next.closeEmptyGroups).toBe(false);
		expect(next.settingsRev).toBe(EDITOR_SETTINGS_REV);
	});

	it('历史 true 数据迁移后保持 true 并升级修订号', () => {
		const next = migrateEditorSettingsOnLoad({ closeEmptyGroups: true });
		expect(next.closeEmptyGroups).toBe(true);
		expect(next.settingsRev).toBe(EDITOR_SETTINGS_REV);
	});

	it('未携带 closeEmptyGroups 字段的历史数据回落默认 true', () => {
		const next = migrateEditorSettingsOnLoad({ fontSize: 16 });
		expect(next.closeEmptyGroups).toBe(true);
		expect(next.fontSize).toBe(16);
	});

	it('缺失字段回落默认值（部分持久化切片不产生 undefined 空洞）', () => {
		const next = migrateEditorSettingsOnLoad({ tabSize: 2 });
		expect(next.fontSize).toBe(defaultEditorSettings().fontSize);
		expect(next.enablePreview).toBe(defaultEditorSettings().enablePreview);
	});

	it('布尔型 wordWrap 历史脏值按语义映射为字符串枚举（true→on / false→off）', () => {
		expect(migrateEditorSettingsOnLoad({ wordWrap: true } as never).wordWrap).toBe('on');
		expect(migrateEditorSettingsOnLoad({ wordWrap: false } as never).wordWrap).toBe('off');
	});

	it('枚举项非法值回落默认取值（下拉框始终有可选项、不会渲染空白）', () => {
		const next = migrateEditorSettingsOnLoad({
			wordWrap: 'nonsense',
			lineNumbers: 'nonsense',
			renderWhitespace: 'nonsense',
			showTabs: 'nonsense',
			tabSizing: 'nonsense',
			splitSizing: 'nonsense',
		} as never);
		const defaults = defaultEditorSettings();
		expect(next.wordWrap).toBe(defaults.wordWrap);
		expect(next.lineNumbers).toBe(defaults.lineNumbers);
		expect(next.renderWhitespace).toBe(defaults.renderWhitespace);
		expect(next.showTabs).toBe(defaults.showTabs);
		expect(next.tabSizing).toBe(defaults.tabSizing);
		expect(next.splitSizing).toBe(defaults.splitSizing);
	});

	it('数值项越界或非有限数回落默认取值', () => {
		const defaults = defaultEditorSettings();
		expect(migrateEditorSettingsOnLoad({ fontSize: 999 } as never).fontSize).toBe(defaults.fontSize);
		expect(migrateEditorSettingsOnLoad({ fontSize: Number.NaN } as never).fontSize).toBe(defaults.fontSize);
		expect(migrateEditorSettingsOnLoad({ tabSize: 0 } as never).tabSize).toBe(defaults.tabSize);
	});

	it('开关项非布尔值回落默认取值（aria-checked 与视觉态一致）', () => {
		const defaults = defaultEditorSettings();
		const next = migrateEditorSettingsOnLoad({
			highlightModifiedTabs: 'yes',
			enablePreview: 1,
		} as never);
		expect(next.highlightModifiedTabs).toBe(defaults.highlightModifiedTabs);
		expect(next.enablePreview).toBe(defaults.enablePreview);
	});
});
