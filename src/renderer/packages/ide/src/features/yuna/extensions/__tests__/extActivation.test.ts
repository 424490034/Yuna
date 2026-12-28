import { createExtActivationEngine, EMPTY_ACTIVATION_INDEX } from '../../../../../../agent-chat/src/extensions/extActivation';
import type { ExtActivationIndex } from '../../../../../../agent-chat/src/extensions/extActivation';

/** 索引样例：语言 / 命令 / 启动三类各一条 */
function sampleIndex(overrides: Partial<ExtActivationIndex> = {}): ExtActivationIndex {
	return {
		startup: ['demo.startup-ext'],
		byLanguage: { python: ['demo.py-ext'], typescriptreact: ['demo.tsx-ext'] },
		byCommand: { 'demo.hello': ['demo.cmd-ext'] },
		byEvent: {},
		...overrides,
	};
}

describe('createExtActivationEngine · 语言触发', () => {
	it('打开声明该语言的扩展对应文件时返回该扩展 id', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onLanguage('python')).toEqual(['demo.py-ext']);
	});

	it('同一语言再次触发时不重复返回（已激活去重）', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onLanguage('python')).toEqual(['demo.py-ext']);
		expect(engine.onLanguage('python')).toEqual([]);
	});

	it('两侧 languageId 口径不一致时按归一后匹配（typescriptreact 声明 vs typescript 事件）', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onLanguage('typescript')).toEqual(['demo.tsx-ext']);
		// info 反向同理：vscode 口径事件也应命中
		expect(engine.onLanguage('typescriptreact')).toEqual([]);
	});

	it('未声明该语言时返回空数组', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onLanguage('rust')).toEqual([]);
	});

	it('onLanguageGrouped 按声明原文分组（react 声明不并入 typescript 组）', () => {
		const engine = createExtActivationEngine({
			index: sampleIndex({
				byLanguage: {
					typescriptreact: ['demo.tsx-ext'],
					typescript: ['demo.ts-ext'],
				},
			}),
		});
		expect(engine.onLanguageGrouped('typescript')).toEqual([
			{ event: 'onLanguage:typescriptreact', ids: ['demo.tsx-ext'] },
			{ event: 'onLanguage:typescript', ids: ['demo.ts-ext'] },
		]);
		// info 全部触发后再次触发返回空
		expect(engine.onLanguageGrouped('typescript')).toEqual([]);
	});

	it('索引为空时任何语言都不触发', () => {
		const engine = createExtActivationEngine({ index: EMPTY_ACTIVATION_INDEX });
		expect(engine.onLanguage('python')).toEqual([]);
		expect(engine.onCommand('demo.hello')).toEqual([]);
		expect(engine.onStartup()).toEqual([]);
		expect(engine.onEvent('onStartupFinished')).toEqual([]);
	});
});

describe('createExtActivationEngine · 命令触发', () => {
	it('执行声明该命令的扩展命令时返回该扩展 id', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onCommand('demo.hello')).toEqual(['demo.cmd-ext']);
	});

	it('未声明的命令返回空数组且不影响已激活集合', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onCommand('demo.nope')).toEqual([]);
		expect(engine.activated()).toEqual([]);
	});
});

describe('createExtActivationEngine · 通用事件触发', () => {
	it('按完整事件触发（如 onStartupFinished / onView:xxx）', () => {
		const engine = createExtActivationEngine({
			index: sampleIndex({
				byEvent: { onStartupFinished: ['demo.lazy-ext'], 'onView:demo.view': ['demo.view-ext'] },
			}),
		});
		expect(engine.onEvent('onStartupFinished')).toEqual(['demo.lazy-ext']);
		expect(engine.onEvent('onView:demo.view')).toEqual(['demo.view-ext']);
		// info 同一事件再次触发不重复返回
		expect(engine.onEvent('onStartupFinished')).toEqual([]);
	});

	it('未声明的事件返回空数组', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onEvent('onNotebookSerializer:demo.nb')).toEqual([]);
	});
});

describe('createExtActivationEngine · 启动激活与总开关', () => {
	it('总开关关闭（默认）时启动激活不触发任何扩展', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onStartup()).toEqual([]);
		expect(engine.activated()).toEqual([]);
	});

	it('总开关开启时激活声明 `*` 的扩展', () => {
		const engine = createExtActivationEngine({ index: sampleIndex(), activateOnStartup: true });
		expect(engine.onStartup()).toEqual(['demo.startup-ext']);
	});

	it('启动激活后再打开文件仍能激活其它扩展（互不吞并）', () => {
		const engine = createExtActivationEngine({ index: sampleIndex(), activateOnStartup: true });
		engine.onStartup();
		expect(engine.onLanguage('python')).toEqual(['demo.py-ext']);
		expect(engine.activated()).toEqual(['demo.startup-ext', 'demo.py-ext']);
	});

	it('设置页切换启动激活总开关后当前引擎立即按新值裁决且不重复激活', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		expect(engine.onStartup()).toEqual([]);
		engine.setActivateOnStartup(true);
		expect(engine.onStartup()).toEqual(['demo.startup-ext']);
		engine.setActivateOnStartup(false);
		expect(engine.onStartup()).toEqual([]);
		engine.setActivateOnStartup(true);
		expect(engine.onStartup()).toEqual([]);
	});
});

describe('createExtActivationEngine · 状态管理', () => {
	it('activated 按首次触发顺序累计且去重', () => {
		const engine = createExtActivationEngine({
			index: { startup: [], byLanguage: { a: ['demo.x', 'demo.y'], b: ['demo.x'] }, byCommand: {}, byEvent: {} },
		});
		expect(engine.onLanguage('a')).toEqual(['demo.x', 'demo.y']);
		expect(engine.onLanguage('b')).toEqual([]);
		expect(engine.activated()).toEqual(['demo.x', 'demo.y']);
	});

	it('reset 后同一事件可再次触发（宿主重启演练）', () => {
		const engine = createExtActivationEngine({ index: sampleIndex() });
		engine.onLanguage('python');
		engine.reset();
		expect(engine.activated()).toEqual([]);
		expect(engine.onLanguage('python')).toEqual(['demo.py-ext']);
	});
});
