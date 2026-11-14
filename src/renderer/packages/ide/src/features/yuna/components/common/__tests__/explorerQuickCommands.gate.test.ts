/**
 * explorerQuickCommands 门控单测 — 命令可用性判定矩阵：
 * 无工作区整体隐藏、无活动文件仅基础命令可用、复制/定位/比较按状态与基线门控。
 */

import {
	EXPLORER_QUICK_COMMAND_IDS,
	resolveExplorerCommandEnabled,
	type ExplorerCommandGate,
	type ExplorerCommandGateInput,
} from '../explorerQuickCommands';

/** 构造门控入参（默认：有工作区、活动主根文件、动作集就绪、可定位、无比较基线） */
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

/** 断言全部命令禁用 */
function expectAllDisabled(enabled: ExplorerCommandGate['enabled']): void {
	for (const id of EXPLORER_QUICK_COMMAND_IDS) {
		expect(enabled[id]).toBe(false);
	}
}

/** 断言基础命令（新建文件/新建文件夹/刷新/折叠全部）可用 */
function expectBasicsEnabled(enabled: ExplorerCommandGate['enabled']): void {
	expect(enabled['explorer.newFile']).toBe(true);
	expect(enabled['explorer.newFolder']).toBe(true);
	expect(enabled['explorer.refresh']).toBe(true);
	expect(enabled['explorer.collapseAll']).toBe(true);
}

describe('resolveExplorerCommandEnabled（命令门控）', () => {
	it('覆盖 8 条命令且标识唯一', () => {
		expect(EXPLORER_QUICK_COMMAND_IDS).toHaveLength(8);
		expect(new Set(EXPLORER_QUICK_COMMAND_IDS).size).toBe(8);
	});

	it('无工作区：整组隐藏且全部禁用', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ hasWorkspace: false }));
		expect(gate.visible).toBe(false);
		expect(Object.keys(gate.enabled)).toHaveLength(8);
		expectAllDisabled(gate.enabled);
	});

	it('有工作区无活动文件：基础命令可用，定位/复制/比较禁用', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ activeFilePath: null }));
		expect(gate.visible).toBe(true);
		expectBasicsEnabled(gate.enabled);
		expect(gate.enabled['explorer.revealActiveFile']).toBe(false);
		expect(gate.enabled['explorer.copyActivePath']).toBe(false);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('活动文件路径为空白串等价于无活动文件', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ activeFilePath: '   ' }));
		expect(gate.enabled['explorer.copyActivePath']).toBe(false);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('有活动文件：定位与复制可用，无基线时比较禁用', () => {
		const gate = resolveExplorerCommandEnabled(gateInput());
		expectBasicsEnabled(gate.enabled);
		expect(gate.enabled['explorer.revealActiveFile']).toBe(true);
		expect(gate.enabled['explorer.copyActivePath']).toBe(true);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(true);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('活动 tab 为虚拟内容：复制禁用，定位仍按目标可用', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ activeIsVirtual: true }));
		expect(gate.enabled['explorer.copyActivePath']).toBe(false);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(gate.enabled['explorer.revealActiveFile']).toBe(true);
	});

	it('动作集未就绪：复制禁用，定位不受影响', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ hasActionSet: false }));
		expect(gate.enabled['explorer.copyActivePath']).toBe(false);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(false);
		expect(gate.enabled['explorer.revealActiveFile']).toBe(true);
	});

	it('显示活动文件无定位目标：定位禁用，其他命令不受影响', () => {
		const gate = resolveExplorerCommandEnabled(gateInput({ canRevealActiveFile: false }));
		expect(gate.enabled['explorer.revealActiveFile']).toBe(false);
		expect(gate.enabled['explorer.copyActivePath']).toBe(true);
		expectBasicsEnabled(gate.enabled);
	});

	it('比较基线同根异文件：比较可用', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({ compareBaseline: { relPath: 'src/b.ts', rootKey: 'main' } }),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(true);
		expect(gate.enabled['explorer.copyActivePath']).toBe(true);
	});

	it('参考根内同根异文件：比较可用', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({
				activeFilePath: 'src/app.ts',
				activeRootKey: 'ref-a',
				compareBaseline: { relPath: 'src/b.ts', rootKey: 'ref-a' },
			}),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(true);
	});

	it('比较基线与活动文件相同：比较禁用', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({ compareBaseline: { relPath: 'src/app.ts', rootKey: 'main' } }),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('活动路径带反斜杠时归一后仍识别为同一文件：比较禁用', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({
				activeFilePath: 'src\\app.ts',
				compareBaseline: { relPath: 'src/app.ts', rootKey: 'main' },
			}),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});

	it('比较基线跨根：比较禁用，复制不受影响', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({ compareBaseline: { relPath: 'src/b.ts', rootKey: 'ref-a' } }),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
		expect(gate.enabled['explorer.copyActivePath']).toBe(true);
		expect(gate.enabled['explorer.copyActiveRelativePath']).toBe(true);
	});

	it('无活动文件时即使存在比较基线也禁用比较', () => {
		const gate = resolveExplorerCommandEnabled(
			gateInput({ activeFilePath: null, compareBaseline: { relPath: 'src/b.ts', rootKey: 'main' } }),
		);
		expect(gate.enabled['explorer.compareWithSelected']).toBe(false);
	});
});
