/**
 * explorerRevealTarget 测试 — 编辑器激活文件 → 资源管理器联动定位目标计算。
 * 覆盖：autoReveal 开关、活动 tab 缺失/空路径、已知根（主+参考）命中、
 * 未命中根（ext 外部文件 / git-error 虚拟文档）、失联根不下发、rootKey 缺省回落主根。
 */

import { resolveExplorerRevealTarget } from '../../../../../../agent-chat/src/explorer/explorerRevealTarget';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';

/** 主根 folder 构造（默认可达） */
function mainFolder(exists: boolean = true): YunaFolder {
	return { rootKey: 'main', absPath: 'd:/proj', name: 'proj', kind: 'main', exists };
}

/** 参考根 folder 构造（默认可达） */
function refFolder(rootKey: string, exists: boolean = true): YunaFolder {
	return { rootKey, absPath: `d:/${rootKey}`, name: rootKey, kind: 'reference', exists };
}

describe('resolveExplorerRevealTarget', () => {
	it('autoReveal 关闭时不联动（即便命中已知根）', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: false,
				activeTab: { rootKey: 'main', filePath: 'src/a.ts' },
				folders: [mainFolder()],
			}),
		).toBeNull();
	});

	it('无活动 tab 时不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: null,
				folders: [mainFolder()],
			}),
		).toBeNull();
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: undefined,
				folders: [mainFolder()],
			}),
		).toBeNull();
	});

	it('活动 tab 路径为空时不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'main', filePath: '   ' },
				folders: [mainFolder()],
			}),
		).toBeNull();
	});

	it('主根命中：返回主根 + 归一化相对路径', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'main', filePath: ' src\\a\\b.ts ' },
				folders: [mainFolder()],
			}),
		).toEqual({ rootKey: 'main', rel: 'src/a/b.ts' });
	});

	it('参考根命中：返回参考根 rootKey（不回落主根）', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'd:/ref', filePath: 'lib/c.ts' },
				folders: [mainFolder(), refFolder('d:/ref')],
			}),
		).toEqual({ rootKey: 'd:/ref', rel: 'lib/c.ts' });
	});

	it('rootKey 缺省回落主根', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { filePath: 'x.ts' },
				folders: [mainFolder()],
			}),
		).toEqual({ rootKey: 'main', rel: 'x.ts' });
	});

	it('未命中已知根（外部文件 ext）不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'ext', filePath: 'd:/outside/x.ts' },
				folders: [mainFolder(), refFolder('d:/ref')],
			}),
		).toBeNull();
	});

	it('未命中已知根（git 虚拟文档 git-error）不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'git-error', filePath: '1700000000000' },
				folders: [mainFolder(), refFolder('d:/ref')],
			}),
		).toBeNull();
	});

	it('已知根但失联（exists=false）不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'main', filePath: 'a.ts' },
				folders: [mainFolder(false)],
			}),
		).toBeNull();
	});

	it('folders 为空时不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				activeTab: { rootKey: 'main', filePath: 'a.ts' },
				folders: [],
			}),
		).toBeNull();
	});

	it('autoRevealExclude 命中自身或祖先目录时不联动', () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: true,
				autoRevealExclude: ['**/node_modules'],
				activeTab: { rootKey: 'main', filePath: 'node_modules/pkg/index.js' },
				folders: [mainFolder()],
			}),
		).toBeNull();
		expect(
			resolveExplorerRevealTarget({
				autoReveal: 'focusNoScroll',
				autoRevealExclude: ['**/node_modules'],
				activeTab: { rootKey: 'main', filePath: 'src/app.ts' },
				folders: [mainFolder()],
			}),
		).toEqual({ rootKey: 'main', rel: 'src/app.ts' });
	});

	it("autoReveal='off' 与 false 同义不联动", () => {
		expect(
			resolveExplorerRevealTarget({
				autoReveal: 'off',
				activeTab: { rootKey: 'main', filePath: 'a.ts' },
				folders: [mainFolder()],
			}),
		).toBeNull();
	});
});
