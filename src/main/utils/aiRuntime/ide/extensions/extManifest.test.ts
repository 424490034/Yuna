/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import {
	extensionsForCommand,
	extensionsForLanguage,
	indexActivationEvents,
	parseExtensionManifest,
} from './extManifest';

/** 测试用扩展目录（规范化的绝对路径，保证沙箱比较稳定） */
const EXT_DIR = path.resolve(os.tmpdir(), 'ext-manifest-test', 'demo.demo-ext');

/** 构造合法清单原始对象（可覆写字段） */
function rawManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		name: 'demo-ext',
		publisher: 'demo',
		version: '1.2.3',
		displayName: 'Demo Ext',
		description: '一个演示扩展',
		main: './out/extension.js',
		activationEvents: ['onLanguage:python', 'onCommand:demo.hello'],
		contributes: {
			languages: [{ id: 'python', extensions: ['.py'], aliases: ['Python'] }],
			commands: [{ command: 'demo.hello', title: 'Hello' }],
			configuration: { properties: { 'demo.enabled': { type: 'boolean' } } },
		},
		...overrides,
	};
}

describe('parseExtensionManifest · 合法清单', () => {
	it('解析出身份、入口、激活事件与白名单 contributes', () => {
		const manifest = parseExtensionManifest(rawManifest(), EXT_DIR);

		expect(manifest.id).toBe('demo.demo-ext');
		expect(manifest.publisher).toBe('demo');
		expect(manifest.name).toBe('demo-ext');
		expect(manifest.version).toBe('1.2.3');
		expect(manifest.displayName).toBe('Demo Ext');
		expect(manifest.main).toBe('./out/extension.js');
		expect(manifest.activationEvents).toEqual(['onLanguage:python', 'onCommand:demo.hello']);
		expect(manifest.contributes.languages).toEqual([{ id: 'python', extensions: ['.py'], aliases: ['Python'] }]);
		expect(manifest.contributes.commands).toEqual([{ command: 'demo.hello', title: 'Hello' }]);
		expect(manifest.contributes.configuration).toEqual([
			{ properties: { 'demo.enabled': { type: 'boolean' } } },
		]);
	});

	it('保留原始清单（供宿主 registerExtension 使用，不做裁剪）', () => {
		const raw = rawManifest({ contributes: { languages: [], customMenus: { a: 1 } } });
		const manifest = parseExtensionManifest(raw, EXT_DIR);
		expect(manifest.raw).toBe(raw);
	});

	it('未声明 main 时为空（纯语法/主题包）', () => {
		const manifest = parseExtensionManifest(rawManifest({ main: undefined }), EXT_DIR);
		expect(manifest.main).toBeNull();
	});

	it('contributes 缺失时回落空集合', () => {
		const manifest = parseExtensionManifest(rawManifest({ contributes: undefined }), EXT_DIR);
		expect(manifest.contributes).toEqual({
			languages: [],
			commands: [],
			configuration: [],
			grammars: [],
			snippets: [],
		});
	});

	it('contributes.configuration 数组形态保留全部合法 section', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					configuration: [
						{ title: 'A', properties: { 'a.x': { type: 'boolean' } } },
						'bad',
						{ title: 'B', properties: { 'b.y': { type: 'string' } } },
					],
				},
			}),
			EXT_DIR
		);
		expect(manifest.contributes.configuration).toEqual([
			{ title: 'A', properties: { 'a.x': { type: 'boolean' } } },
			{ title: 'B', properties: { 'b.y': { type: 'string' } } },
		]);
	});
});

describe('parseExtensionManifest · 非法与越界', () => {
	it('根节点不是对象时抛错', () => {
		expect(() => parseExtensionManifest(['oops'], EXT_DIR)).toThrow(/根节点不是对象/);
	});

	it('缺少 publisher/name/version 时抛错', () => {
		expect(() => parseExtensionManifest(rawManifest({ publisher: undefined }), EXT_DIR)).toThrow(
			/缺少 publisher\/name\/version/
		);
		expect(() => parseExtensionManifest(rawManifest({ name: '' }), EXT_DIR)).toThrow(
			/缺少 publisher\/name\/version/
		);
	});

	it('main 上跳越界时抛错', () => {
		expect(() => parseExtensionManifest(rawManifest({ main: '../outside.js' }), EXT_DIR)).toThrow(/入口越界/);
	});

	it('main 为绝对路径时抛错', () => {
		expect(() =>
			parseExtensionManifest(rawManifest({ main: path.resolve(os.tmpdir(), 'outside.js') }), EXT_DIR)
		).toThrow(/入口越界/);
	});
});

describe('parseExtensionManifest · 白名单过滤', () => {
	it('contributes 未知字段被丢弃（不进入解析结果）', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					languages: [{ id: 'python' }],
					// info 未在白名单内的字段一律不进结果，防注入面
					unknownDangerousField: { inject: '<script>' },
					menus: { 'editor/context': [] },
				},
			}),
			EXT_DIR
		);
		expect(Object.keys(manifest.contributes).sort()).toEqual([
			'commands',
			'configuration',
			'grammars',
			'languages',
			'snippets',
		]);
	});

	it('languages 非对象条目与缺 id 条目被过滤', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					languages: [{ id: 'python' }, 'oops', { extensions: ['.x'] }, { id: '' }],
				},
			}),
			EXT_DIR
		);
		expect(manifest.contributes.languages).toEqual([{ id: 'python', extensions: [], aliases: [] }]);
	});

	it('commands 缺 command 或非对象条目被过滤', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					commands: [{ command: 'demo.a', title: 'A' }, { title: 'no-command' }, 'oops'],
				},
			}),
			EXT_DIR
		);
		expect(manifest.contributes.commands).toEqual([{ command: 'demo.a', title: 'A' }]);
	});

	it('grammars / snippets 仅保留白名单字段', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					grammars: [
						{ language: 'python', scopeName: 'source.python', path: './syntaxes/python.tmLanguage.json' },
						{ scopeName: 'missing.language' },
					],
					snippets: [{ language: 'python', path: './snippets/python.json' }, { path: 'no-lang.json' }],
				},
			}),
			EXT_DIR
		);
		expect(manifest.contributes.grammars).toEqual([
			{ language: 'python', scopeName: 'source.python', path: './syntaxes/python.tmLanguage.json' },
		]);
		expect(manifest.contributes.snippets).toEqual([{ language: 'python', path: './snippets/python.json' }]);
	});

	it('grammars / snippets 的 path 越界被拒绝（条目丢弃）', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				contributes: {
					grammars: [{ language: 'python', scopeName: 'source.python', path: '../../evil.json' }],
					snippets: [{ language: 'python', path: path.resolve(os.tmpdir(), 'evil.json') }],
				},
			}),
			EXT_DIR
		);
		expect(manifest.contributes.grammars).toEqual([]);
		expect(manifest.contributes.snippets).toEqual([]);
	});

	it('activationEvents 非字符串与空串被过滤', () => {
		const manifest = parseExtensionManifest(
			rawManifest({ activationEvents: ['onLanguage:python', '', 42, null, 'onCommand:demo.a'] }),
			EXT_DIR
		);
		// info 显式事件在前，贡献点隐含事件随后追加（contributes.commands 声明了 demo.hello）
		expect(manifest.activationEvents).toEqual([
			'onLanguage:python',
			'onCommand:demo.a',
			'onCommand:demo.hello',
		]);
	});

	it('activationEvents 缺失但声明了 languages 时按 onLanguage 兜底', () => {
		const manifest = parseExtensionManifest(
			rawManifest({ activationEvents: undefined, contributes: { languages: [{ id: 'python' }] } }),
			EXT_DIR
		);
		expect(manifest.activationEvents).toEqual(['onLanguage:python']);
	});

	it('贡献点隐含生成激活事件（命令 / 语言 / 视图分组 / 自定义编辑器 / 任务类型）', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				activationEvents: undefined,
				contributes: {
					commands: [{ command: 'demo.run' }],
					languages: [{ id: 'python' }],
					views: {
						explorer: [{ id: 'demo.view.a' }, { id: 'demo.view.b' }],
						other: [{ id: 'demo.view.c' }],
					},
					customEditors: [{ viewType: 'demo.editor' }],
					taskDefinitions: [{ type: 'demo-task' }],
				},
			}),
			EXT_DIR
		);
		expect(manifest.activationEvents).toEqual([
			'onCommand:demo.run',
			'onLanguage:python',
			'onView:demo.view.a',
			'onView:demo.view.b',
			'onView:demo.view.c',
			'onCustomEditor:demo.editor',
			'onTaskType:demo-task',
		]);
	});

	it('未声明入口点时只保留显式事件（没有代码可被激活）', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				main: undefined,
				activationEvents: ['onLanguage:python'],
				contributes: { commands: [{ command: 'demo.run' }] },
			}),
			EXT_DIR
		);
		expect(manifest.activationEvents).toEqual(['onLanguage:python']);
	});

	it('显式事件与贡献点隐含事件重复时去重', () => {
		const manifest = parseExtensionManifest(
			rawManifest({
				activationEvents: ['onCommand:demo.hello'],
				contributes: { commands: [{ command: 'demo.hello' }] },
			}),
			EXT_DIR
		);
		expect(manifest.activationEvents).toEqual(['onCommand:demo.hello']);
	});

	it('裸 onUri 按扩展 id 规范化', () => {
		const manifest = parseExtensionManifest(
			rawManifest({ activationEvents: ['onUri'], contributes: {} }),
			EXT_DIR
		);
		expect(manifest.activationEvents).toEqual(['onUri:demo.demo-ext']);
	});
});

describe('激活事件索引', () => {
	/** 便捷构造已解析清单 */
	function manifestOf(activationEvents: string[], id = 'demo.demo-ext') {
		const [publisher, name] = id.split('.');
		// info 覆写 contributes 为空：本组用例只验证显式激活事件的分类，不受隐含生成事件干扰
		return parseExtensionManifest(
			rawManifest({ publisher, name, activationEvents, contributes: {} }),
			path.resolve(os.tmpdir(), 'ext-manifest-test', id)
		);
	}

	it('按 onLanguage / onCommand / * 分类，忽略其余事件类型', () => {
		const index = indexActivationEvents([
			manifestOf(['onLanguage:python', 'onCommand:demo.a', '*', 'onDebug:python', 'onView:explorer'], 'a.one'),
			manifestOf(['onLanguage:python'], 'b.two'),
		]);

		expect(index.startup).toEqual(['a.one']);
		expect(index.byLanguage.python).toEqual(['a.one', 'b.two']);
		expect(index.byCommand['demo.a']).toEqual(['a.one']);
		expect(index.byLanguage).not.toHaveProperty('python.onDebug');
	});

	it('同一扩展重复声明同一语言时去重', () => {
		const index = indexActivationEvents([manifestOf(['onLanguage:python', 'onLanguage:python'], 'a.one')]);
		expect(index.byLanguage.python).toEqual(['a.one']);
	});

	it('查询语言 / 命令时返回对应扩展（无命中返回空数组）', () => {
		const index = indexActivationEvents([
			manifestOf(['onLanguage:python', 'onCommand:demo.a'], 'a.one'),
			manifestOf(['onLanguage:rust'], 'b.two'),
		]);
		expect(extensionsForLanguage(index, 'python')).toEqual(['a.one']);
		expect(extensionsForCommand(index, 'demo.a')).toEqual(['a.one']);
		expect(extensionsForLanguage(index, 'go')).toEqual([]);
		expect(extensionsForCommand(index, 'demo.missing')).toEqual([]);
	});
});
