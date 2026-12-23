/** explorerWiringCore 单测 — 分组映射 / 导入只读门禁 / 命令清单门控 */

import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { ExplorerCommandGateInput } from '../../components/common/explorerQuickCommands';
import {
	buildExplorerQuickCommands,
	buildOpenEditorGroups,
	resolveExplorerImportReadonly,
	type ExplorerQuickCommandHandlers,
} from '../explorerWiringCore';

/** 测试用文案函数：直接回显 key */
const t: TFunction = (key) => key;

/** 构造命令门控入参（默认：有工作区、活动主根文件、动作集就绪、可定位、无比较基线） */
function gateInput(overrides: Partial<ExplorerCommandGateInput> = {}): ExplorerCommandGateInput {
	return {
		hasWorkspace: true,
		activeFilePath: 'src/app.ts',
		activeRootKey: 'main',
		hasActionSet: true,
		activeIsVirtual: false,
		canRevealActiveFile: true,
		compareBaseline: null,
		...overrides,
	};
}

/** 构造命令执行回调集合（记录调用名） */
function commandHandlers(calls: string[]): ExplorerQuickCommandHandlers {
	return {
		newFile: () => calls.push('newFile'),
		newFolder: () => calls.push('newFolder'),
		refresh: () => calls.push('refresh'),
		collapseAll: () => calls.push('collapseAll'),
		revealActiveFile: () => calls.push('revealActiveFile'),
		copyActivePath: () => calls.push('copyActivePath'),
		copyActiveRelativePath: () => calls.push('copyActiveRelativePath'),
		compareWithSelected: () => calls.push('compareWithSelected'),
	};
}

describe('buildOpenEditorGroups（分组映射）', () => {
	it('单组不启用分组视图', () => {
		expect(buildOpenEditorGroups([{ id: 'g1', tabIds: ['a'] }], t)).toBeUndefined();
	});

	it('无分组返回 undefined', () => {
		expect(buildOpenEditorGroups([], t)).toBeUndefined();
	});

	it('多组按序映射组标识、序号文案与标签序列', () => {
		const groups = buildOpenEditorGroups(
			[
				{ id: 'g1', tabIds: ['a', 'b'] },
				{ id: 'g2', tabIds: ['c'] },
			],
			(key, params) => (key === 'explorer.openEditorsGroupLabel' ? `组${params?.n}` : key),
		);
		expect(groups).toEqual([
			{ groupId: 'g1', label: '组1', tabIds: ['a', 'b'] },
			{ groupId: 'g2', label: '组2', tabIds: ['c'] },
		]);
	});
});

describe('resolveExplorerImportReadonly（导入只读门禁）', () => {
	it('参考根不可编辑时整体只读', () => {
		expect(
			resolveExplorerImportReadonly({ rootKey: 'ref-a', rel: 'src/a.ts', referencesEditable: false }),
		).toBe(true);
	});

	it('参考根可编辑时按 glob 判定', () => {
		expect(
			resolveExplorerImportReadonly({
				rootKey: 'ref-a',
				rel: 'src/a.ts',
				referencesEditable: true,
				include: ['vendor/**'],
			}),
		).toBe(false);
	});

	it('主根不受参考根可编辑开关影响', () => {
		expect(
			resolveExplorerImportReadonly({ rootKey: 'main', rel: 'src/a.ts', referencesEditable: false }),
		).toBe(false);
	});

	it('根自身始终非只读', () => {
		expect(
			resolveExplorerImportReadonly({
				rootKey: 'main',
				rel: '',
				referencesEditable: true,
				include: ['**'],
			}),
		).toBe(false);
	});

	it('命中只读 glob 时只读，exclude 命中时豁免', () => {
		expect(
			resolveExplorerImportReadonly({ rootKey: 'main', rel: 'vendor/lib.ts', include: ['vendor/**'] }),
		).toBe(true);
		expect(
			resolveExplorerImportReadonly({
				rootKey: 'main',
				rel: 'vendor/editable.ts',
				include: ['vendor/**'],
				exclude: ['vendor/editable.ts'],
			}),
		).toBe(false);
	});
});

describe('buildExplorerQuickCommands（命令面板门控）', () => {
	it('无工作区返回空清单（整组隐藏）', () => {
		const calls: string[] = [];
		expect(buildExplorerQuickCommands(gateInput({ hasWorkspace: false }), commandHandlers(calls), t)).toEqual([]);
	});

	it('有工作区注册 8 条命令且标识唯一', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(gateInput(), commandHandlers(calls), t);
		expect(commands).toHaveLength(8);
		expect(new Set(commands.map((c) => c.id)).size).toBe(8);
	});

	it('无活动文件：基础命令可用，定位/复制/比较禁用', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(
			gateInput({ activeFilePath: null }),
			commandHandlers(calls),
			t,
		);
		const enabled = Object.fromEntries(commands.map((c) => [c.id, c.enabled]));
		expect(enabled['explorer.newFile']).toBe(true);
		expect(enabled['explorer.newFolder']).toBe(true);
		expect(enabled['explorer.refresh']).toBe(true);
		expect(enabled['explorer.collapseAll']).toBe(true);
		expect(enabled['explorer.revealActiveFile']).toBe(false);
		expect(enabled['explorer.copyActivePath']).toBe(false);
		expect(enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('活动文件非虚拟：定位与复制可用，无基线时比较禁用', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(gateInput(), commandHandlers(calls), t);
		const enabled = Object.fromEntries(commands.map((c) => [c.id, c.enabled]));
		expect(enabled['explorer.revealActiveFile']).toBe(true);
		expect(enabled['explorer.copyActivePath']).toBe(true);
		expect(enabled['explorer.copyActiveRelativePath']).toBe(true);
		expect(enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('活动文件为虚拟内容：复制禁用', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(
			gateInput({ activeIsVirtual: true }),
			commandHandlers(calls),
			t,
		);
		const enabled = Object.fromEntries(commands.map((c) => [c.id, c.enabled]));
		expect(enabled['explorer.copyActivePath']).toBe(false);
		expect(enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(enabled['explorer.revealActiveFile']).toBe(true);
	});

	it('比较基线同根异文件时比较可用', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(
			gateInput({ compareBaseline: { relPath: 'src/b.ts', rootKey: 'main' } }),
			commandHandlers(calls),
			t,
		);
		const enabled = Object.fromEntries(commands.map((c) => [c.id, c.enabled]));
		expect(enabled['explorer.compareWithSelected']).toBe(true);
	});

	it('比较基线与活动文件相同或跨根时比较禁用', () => {
		const same = buildExplorerQuickCommands(
			gateInput({ compareBaseline: { relPath: 'src/app.ts', rootKey: 'main' } }),
			commandHandlers([]),
			t,
		);
		expect(same.find((c) => c.id === 'explorer.compareWithSelected')?.enabled).toBe(false);

		const crossRoot = buildExplorerQuickCommands(
			gateInput({ compareBaseline: { relPath: 'src/b.ts', rootKey: 'ref-a' } }),
			commandHandlers([]),
			t,
		);
		expect(crossRoot.find((c) => c.id === 'explorer.compareWithSelected')?.enabled).toBe(false);
	});

	it('执行回调按命令 id 分发', () => {
		const calls: string[] = [];
		const commands = buildExplorerQuickCommands(gateInput(), commandHandlers(calls), t);
		for (const command of commands) {
			command.run();
		}
		expect(calls).toEqual([
			'newFile',
			'newFolder',
			'refresh',
			'collapseAll',
			'revealActiveFile',
			'copyActivePath',
			'copyActiveRelativePath',
			'compareWithSelected',
		]);
	});
});
