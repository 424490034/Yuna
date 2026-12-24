/**
 * searchSettings 单测：glob 解析、字段校验归一、编码换算、文件类型预设。
 * 覆盖非法持久化值回退默认这一关键不变量（手改存储/旧版本残留不得污染搜索行为）。
 */
import {
	DEFAULT_SEARCH_SETTINGS,
	formatGlobList,
	parseGlobList,
	readSearchSettings,
	SEARCH_ENCODING_OPTIONS,
	SEARCH_INCLUDE_PRESETS,
	toMaxFileSizeBytes,
	toggleIncludePreset,
	writeSearchSettings,
	type SearchSettings,
} from '../../../../../../agent-chat/src/utils/searchSettings';
import { resetLocalStoreForTests, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

/** 清理持久化缓存，保证用例间隔离 */
beforeEach(() => {
	resetLocalStoreForTests();
});

describe('parseGlobList', () => {
	it('逐行解析并去空白', () => {
		expect(parseGlobList('**/dist\n  **/out  \n')).toEqual(['**/dist', '**/out']);
	});

	it('忽略空行与注释行', () => {
		expect(parseGlobList('\n# 注释\n**/dist\n\n')).toEqual(['**/dist']);
	});

	it('去重且保持首次出现顺序', () => {
		expect(parseGlobList('**/a\n**/b\n**/a\n')).toEqual(['**/a', '**/b']);
	});

	it('空输入返回空数组', () => {
		expect(parseGlobList('')).toEqual([]);
		expect(parseGlobList('   \n  ')).toEqual([]);
	});
});

describe('formatGlobList', () => {
	it('列表转多行文本可被 parseGlobList 还原', () => {
		const list = ['**/dist', '**/out'];
		expect(parseGlobList(formatGlobList(list))).toEqual(list);
	});
});

describe('readSearchSettings 默认值', () => {
	it('未写入时返回默认值', () => {
		expect(readSearchSettings()).toEqual(DEFAULT_SEARCH_SETTINGS);
	});

	it('默认值与设计一致（便于发现意外漂移）', () => {
		const s = DEFAULT_SEARCH_SETTINGS;
		expect(s.maxResults).toBe(20000);
		expect(s.maxFileSizeMb).toBe(20);
		expect(s.followSymlinks).toBe(true);
		expect(s.smartCase).toBe(true);
		expect(s.useIgnoreFiles).toBe(true);
		expect(s.respectExcludeSettings).toBe(true);
		expect(s.useGlobalIgnoreFiles).toBe(false);
		expect(s.useParentIgnoreFiles).toBe(false);
		expect(s.encoding).toBe('utf8');
		// info AI 检索默认使用宽口径范围，需用户显式开启后才继承 IDE 配置
		expect(s.aiUseIdeSearchSettings).toBe(false);
	});
});

describe('writeSearchSettings 归一校验', () => {
	it('正常值原样往返', () => {
		const next: SearchSettings = {
			...DEFAULT_SEARCH_SETTINGS,
			searchExclude: ['**/dist'],
			maxResults: 50000,
			encoding: 'gbk',
		};
		writeSearchSettings(next);
		expect(readSearchSettings()).toEqual(next);
	});

	it('maxResults 为 0 归一为不限量（null）', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, maxResults: 0 });
		expect(readSearchSettings().maxResults).toBeNull();
	});

	it('maxResults 显式 null 保持不限量', () => {
		writeLocal('yuna.search.settings', { ...DEFAULT_SEARCH_SETTINGS, maxResults: null });
		expect(readSearchSettings().maxResults).toBeNull();
	});

	it('maxResults 字段缺失时回落默认 20000（而非误判为不限量）', () => {
		writeLocal('yuna.search.settings', { encoding: 'gbk' });
		expect(readSearchSettings().maxResults).toBe(20000);
	});

	it('maxResults 非数字类型时回落默认 20000', () => {
		writeLocal('yuna.search.settings', { ...DEFAULT_SEARCH_SETTINGS, maxResults: 'abc' });
		expect(readSearchSettings().maxResults).toBe(20000);
	});

	it('maxResults 为负数归一为不限量', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, maxResults: -5 });
		expect(readSearchSettings().maxResults).toBeNull();
	});

	it('maxResults 取整（避免小数条数）', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, maxResults: 1000.7 });
		expect(readSearchSettings().maxResults).toBe(1000);
	});

	it('maxFileSizeMb 负数归一为 0（不限制）', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, maxFileSizeMb: -3 });
		expect(readSearchSettings().maxFileSizeMb).toBe(0);
	});

	it('maxFileSizeMb 超上限被截断（防止误填拖垮扫描）', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, maxFileSizeMb: 999999 });
		expect(readSearchSettings().maxFileSizeMb).toBe(4096);
	});

	it('非法编码回退 utf8', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, encoding: 'not-a-real-encoding' });
		expect(readSearchSettings().encoding).toBe('utf8');
	});

	it('列表字段非字符串元素被过滤', () => {
		writeLocal('yuna.search.settings', { ...DEFAULT_SEARCH_SETTINGS, searchExclude: ['**/ok', 42, null] });
		expect(readSearchSettings().searchExclude).toEqual(['**/ok']);
	});

	it('关闭主开关时全局/父目录忽略被强制关闭', () => {
		writeSearchSettings({
			...DEFAULT_SEARCH_SETTINGS,
			useIgnoreFiles: false,
			useGlobalIgnoreFiles: true,
			useParentIgnoreFiles: true,
		});
		const s = readSearchSettings();
		expect(s.useIgnoreFiles).toBe(false);
		expect(s.useGlobalIgnoreFiles).toBe(false);
		expect(s.useParentIgnoreFiles).toBe(false);
	});

	it('主开关开启时保留全局/父目录忽略设置', () => {
		writeSearchSettings({
			...DEFAULT_SEARCH_SETTINGS,
			useIgnoreFiles: true,
			useGlobalIgnoreFiles: true,
			useParentIgnoreFiles: true,
		});
		const s = readSearchSettings();
		expect(s.useGlobalIgnoreFiles).toBe(true);
		expect(s.useParentIgnoreFiles).toBe(true);
	});

	it('respectExcludeSettings 布尔值原样往返', () => {
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, respectExcludeSettings: false });
		expect(readSearchSettings().respectExcludeSettings).toBe(false);
		writeSearchSettings({ ...DEFAULT_SEARCH_SETTINGS, respectExcludeSettings: true });
		expect(readSearchSettings().respectExcludeSettings).toBe(true);
	});

	it('respectExcludeSettings 字段缺失或非法时回落默认 true', () => {
		writeLocal('yuna.search.settings', { respectExcludeSettings: 'yes' });
		expect(readSearchSettings().respectExcludeSettings).toBe(true);
		writeLocal('yuna.search.settings', { encoding: 'gbk' });
		expect(readSearchSettings().respectExcludeSettings).toBe(true);
	});
});

describe('toMaxFileSizeBytes', () => {
	it('MB 换算为字节', () => {
		expect(toMaxFileSizeBytes(20)).toBe(20 * 1024 * 1024);
		expect(toMaxFileSizeBytes(1)).toBe(1024 * 1024);
	});

	it('0 与负数返回 undefined（不限制，省略 rg 参数）', () => {
		expect(toMaxFileSizeBytes(0)).toBeUndefined();
		expect(toMaxFileSizeBytes(-1)).toBeUndefined();
	});

	it('小数向下取整', () => {
		expect(toMaxFileSizeBytes(1.5)).toBe(1572864);
	});
});

describe('编码选项', () => {
	it('utf8 在首位且各值唯一', () => {
		expect(SEARCH_ENCODING_OPTIONS[0].value).toBe('utf8');
		const values = SEARCH_ENCODING_OPTIONS.map((o) => o.value);
		expect(new Set(values).size).toBe(values.length);
	});

	it('覆盖中文常用编码', () => {
		const values = SEARCH_ENCODING_OPTIONS.map((o) => o.value);
		expect(values).toEqual(expect.arrayContaining(['utf8', 'gbk', 'gb18030', 'big5']));
	});
});

describe('SEARCH_INCLUDE_PRESETS', () => {
	it('覆盖主流后端语言且 value 唯一', () => {
		const values = SEARCH_INCLUDE_PRESETS.map((p) => p.value);
		expect(values).toEqual(
			expect.arrayContaining(['*.py', '*.go', '*.java', '*.kt', '*.rs', '*.php', '*.rb', '*.cpp', '*.cs']),
		);
		expect(new Set(values).size).toBe(values.length);
	});

	it('每个预设都有非空短标签', () => {
		for (const preset of SEARCH_INCLUDE_PRESETS) {
			expect(preset.label.length).toBeGreaterThan(0);
		}
	});
});

describe('toggleIncludePreset', () => {
	it('未包含时追加（空格分隔）', () => {
		expect(toggleIncludePreset('', '*.py')).toBe('*.py');
		expect(toggleIncludePreset('*.ts', '*.py')).toBe('*.ts *.py');
	});

	it('已包含时移除', () => {
		expect(toggleIncludePreset('*.py', '*.py')).toBe('');
		expect(toggleIncludePreset('*.ts *.py', '*.py')).toBe('*.ts');
		expect(toggleIncludePreset('*.py *.ts', '*.py')).toBe('*.ts');
		expect(toggleIncludePreset('*.ts *.py *.go', '*.py')).toBe('*.ts *.go');
	});

	it('输入规整：多余空白与逗号分隔项被归一', () => {
		expect(toggleIncludePreset('*.ts,  *.py ', '*.go')).toBe('*.ts *.py *.go');
	});

	it('重复项去重（保持首次出现顺序）', () => {
		expect(toggleIncludePreset('*.ts *.ts', '*.py')).toBe('*.ts *.py');
	});
});
