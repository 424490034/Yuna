/**
 * useComposerAtMention 知识库文案 i18n 测试（债务：硬编码中文进语言包）：
 * 三处文案（返回库列表 / 库列表面包屑 / 文档列表面包屑）键驱动：
 * 默认无 Provider 走中文回退；I18nProvider en 下输出英文；'{{name}} · 文档' 整键插值。
 */
import type { ReactNode } from 'react';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { I18nProvider, useI18n } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { useComposerAtMention, type AtComposerSlot } from '../../../../../../agent-chat/src/hooks/useComposerAtMention';
import type { WorkspaceFileSearchResult } from '../../../../../../agent-chat/src/hooks/useWorkspaceManager';

/** mock 知识库 API（hook 内 useRequest，测试不真发请求） */
jest.mock('../../../../../../agent-chat/src/apis/knowledgeBase', () => ({
	useKnowledgeBaseList: jest.fn(),
	useKnowledgeItemSearch: jest.fn(),
}));

/** 切断重编译链（react-dom/server 在 ts-jest 下不可达）；文本探针返回含 @ 片段模拟输入框 */
jest.mock('../../../../../../agent-chat/src/utils/composerRichDom', () => ({
	applyFileChipFromAtMention: jest.fn(),
	applyFolderChipFromAtMention: jest.fn(),
	applyKnowledgeBaseChipFromAtMention: jest.fn(),
	applyKnowledgeItemChipFromAtMention: jest.fn(),
	insertKnowledgeBaseChipAtEnd: jest.fn(),
	removeKnowledgeBaseChip: jest.fn(() => false),
	applyStaticMentionInsert: jest.fn(),
	getCaretRectFromRichRoot: jest.fn(() => null),
	readSegmentsFromRoot: jest.fn(() => []),
	textBeforeCaretForAt: jest.fn(() => 'hello @'),
}));

import { useKnowledgeBaseList, useKnowledgeItemSearch } from '../../../../../../agent-chat/src/apis/knowledgeBase';
import {
	applyFileChipFromAtMention,
	applyFolderChipFromAtMention,
	textBeforeCaretForAt,
} from '../../../../../../agent-chat/src/utils/composerRichDom';
import type { AtMenuItem } from '../../../../../../agent-chat/src/utils/composerAtMention';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';

/** 注入的知识库数据源（一个库 + 一条文档，覆盖 bases/items 两视图拉取） */
const fetchKbBases = jest.fn(async () => ({
	data: { list: [{ id: 7, name: '设计文档', description: '产品设计文档' }] },
}));
const fetchKbSearch = jest.fn(async () => ({
	data: { list: [{ id: 'd1', name: '架构说明', path: 'docs/arch.md' }] },
}));

/** 库行夹具（与菜单中真实库行同构） */
const kbRow = {
	id: 'kb:7',
	label: '设计文档',
	insertText: '@设计文档',
	icon: 'book' as const,
	submenu: true,
};

/** 语言切换器（renderHook wrapper 内需要完整 Provider 树） */
function LocaleSwitcher({ children }: { children: ReactNode }) {
	const { setLocale } = useI18n();
	return (
		<div>
			<button type="button" onClick={() => setLocale('en')}>
				switch-en
			</button>
			{children}
		</div>
	);
}

/** 注入 i18n 上下文的 wrapper（Provider + 切换按钮） */
function LocaleWrapper({ children }: { children: ReactNode }) {
	return (
		<I18nProvider>
			<LocaleSwitcher>{children}</LocaleSwitcher>
		</I18nProvider>
	);
}

/** 被测 hook 的 opts 类型（从 hook 签名取，避免手写漂移） */
type AtMentionOpts = Parameters<typeof useComposerAtMention>[2];

/** 渲染被测 hook（最小 opts；bottom 富文本根挂真实节点供 getRich 取用） */
function renderAtMention(
	wrapper?: (props: { children: ReactNode }) => ReactNode,
	overrides: Partial<AtMentionOpts> = {}
) {
	const richRoot = document.createElement('div');
	const richRefs = {
		hero: { current: null },
		bottom: { current: richRoot },
		inline: { current: null },
	};
	const opts: AtMentionOpts = {
		gitChangedPaths: [] as string[],
		currentThreadTitle: '',
		workspaceOpen: true,
		searchFiles: jest.fn(async (): Promise<WorkspaceFileSearchResult> => ({ items: [] })),
		onFileChipPreview: jest.fn(),
		...overrides,
	};
	const setSegments = jest.fn();
	const getSegmentsSetter = jest.fn((_slot: AtComposerSlot) => setSegments);
	return {
		...renderHook(() => useComposerAtMention(getSegmentsSetter, richRefs, opts), { wrapper }),
		richRoot,
	};
}

/** 无 Provider：走 defaultT 中文回退通道 */
describe('useComposerAtMention 知识库文案（zh 回退通道）', () => {
	beforeEach(() => {
		(useKnowledgeBaseList as jest.Mock).mockReturnValue([{}, fetchKbBases]);
		(useKnowledgeItemSearch as jest.Mock).mockReturnValue([{}, fetchKbSearch]);
	});

	it('库行下钻后面包屑为「库名 · 文档」整键', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.openAtSubmenu(kbRow);
		});
		expect(result.current.atMenuBreadcrumb).toBe('设计文档 · 文档');
	});

	it('文档子视图首项为「返回知识库列表」键驱动', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.openAtSubmenu(kbRow);
		});
		expect(result.current.atMenuItems[0]?.id).toBe('kb-back');
		expect(result.current.atMenuItems[0]?.label).toBe('← 返回知识库列表');
	});

	/** 库列表面包屑：items→bases 返回经 applyAtSelection(kb-back) 驱动（与回车选中同链） */
	it('返回库列表后面包屑为「知识库」键驱动', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.openAtSubmenu(kbRow);
		});
		await act(async () => {
			result.current.applyAtSelection({
				id: 'kb-back',
				label: '← 返回知识库列表',
				insertText: '@知识库',
				icon: 'book',
			});
		});
		expect(result.current.atMenuBreadcrumb).toBe('知识库');
	});
});

/** I18nProvider en：标准通道输出英文 */
describe('useComposerAtMention 知识库文案（en 通道）', () => {
	beforeEach(() => {
		(useKnowledgeBaseList as jest.Mock).mockReturnValue([{}, fetchKbBases]);
		(useKnowledgeItemSearch as jest.Mock).mockReturnValue([{}, fetchKbSearch]);
	});

	it('en 下面包屑与返回项均为英文', async () => {
		const { result } = renderAtMention(LocaleWrapper);
		await act(async () => {
			fireEvent.click(document.querySelector('button')!);
		});
		await act(async () => {
			result.current.openAtSubmenu({
				id: 'kb:7',
				label: 'Design Doc',
				insertText: '@Design Doc',
				icon: 'book',
				submenu: true,
			});
		});
		expect(result.current.atMenuBreadcrumb).toBe('Design Doc · Docs');
		expect(result.current.atMenuItems[0]?.label).toBe('← Back to knowledge bases');
	});
});

/** 模型子视图：入口行进入 / 返回行回顶层 / 面包屑键驱动 */
describe('useComposerAtMention 模型子视图', () => {
	beforeEach(() => {
		(useKnowledgeBaseList as jest.Mock).mockReturnValue([{}, fetchKbBases]);
		(useKnowledgeItemSearch as jest.Mock).mockReturnValue([{}, fetchKbSearch]);
	});

	/** 模型入口行夹具（id models，带下钻箭头） */
	const modelsEntry = {
		id: 'models',
		label: '模型',
		insertText: '@model',
		icon: 'model' as const,
		submenu: true,
	};

	it('入口行进入模型子视图后面包屑为「模型」', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.openAtSubmenu(modelsEntry);
		});
		expect(result.current.atMenuBreadcrumb).toBe('模型');
	});

	it('模型子视图首项为「返回主菜单」键驱动', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.applyAtSelection(modelsEntry);
		});
		expect(result.current.atMenuItems[0]?.id).toBe('model-back');
		expect(result.current.atMenuItems[0]?.label).toBe('← 返回主菜单');
	});

	it('返回行回到顶层后面包屑清空', async () => {
		const { result } = renderAtMention();
		await act(async () => {
			result.current.applyAtSelection(modelsEntry);
		});
		await act(async () => {
			result.current.applyAtSelection({
				id: 'model-back',
				label: '← 返回主菜单',
				insertText: '@model',
				icon: 'model',
			});
		});
		expect(result.current.atMenuBreadcrumb).toBeNull();
	});

	it('en 通道下模型子视图文案为英文', async () => {
		const { result } = renderAtMention(LocaleWrapper);
		await act(async () => {
			fireEvent.click(document.querySelector('button')!);
		});
		await act(async () => {
			result.current.applyAtSelection(modelsEntry);
		});
		expect(result.current.atMenuBreadcrumb).toBe('Models');
		expect(result.current.atMenuItems[0]?.label).toBe('← Back to main menu');
	});

	/** 传入模型数据源时顶层仅出现入口行，不再平铺模型/角色行 */
	it('有数据源时顶层含模型入口行且不含平铺模型行', async () => {
		const richRoot = document.createElement('div');
		const richRefs = {
			hero: { current: null },
			bottom: { current: richRoot },
			inline: { current: null },
		};
		const opts = {
			gitChangedPaths: [] as string[],
			currentThreadTitle: '',
			workspaceOpen: true,
			searchFiles: jest.fn(async (): Promise<WorkspaceFileSearchResult> => ({ items: [] })),
			onFileChipPreview: jest.fn(),
			modelMenuSource: {
				models: [{ id: 'gpt-4o', displayName: 'GPT-4o' }],
				roleModels: { judge: 'judge-model' },
			},
		};
		const setSegments = jest.fn();
		const getSegmentsSetter = jest.fn((_slot: AtComposerSlot) => setSegments);
		const { result } = renderHook(() => useComposerAtMention(getSegmentsSetter, richRefs, opts));
		// info 顶层静态项（无文件置顶、无 query）：模型入口行在列，模型/角色平铺行不在列
		const ids = result.current.atMenuItems.map((it) => it.id);
		expect(ids).toContain('models');
		expect(ids).not.toContain('model:gpt-4o');
		expect(ids).not.toContain('role:judge');
		// info 进入子视图后平铺行出现
		await act(async () => {
			result.current.openAtSubmenu(modelsEntry);
		});
		const subIds = result.current.atMenuItems.map((it) => it.id);
		expect(subIds).toContain('model-back');
		expect(subIds).toContain('model:gpt-4o');
		expect(subIds).toContain('role:judge');
	});

	/** 输入模型名时顶层候选直接并入模型行，无需先进入子视图 */
	it('输入模型名时顶层直接命中模型行', async () => {
		jest.useFakeTimers();
		try {
			const { result, richRoot } = renderAtMention(undefined, {
				modelMenuSource: { models: [{ id: 'glm-5', displayName: 'GLM-5' }], roleModels: {} },
			});
			// info 文本探针改为 @模型名：query=glm-5
			(textBeforeCaretForAt as jest.Mock).mockReturnValue('@glm-5');
			await act(async () => {
				result.current.syncAtFromRich(richRoot, 'bottom');
			});
			await act(async () => {
				jest.advanceTimersByTime(100);
			});
			expect(result.current.atMenuItems.map((it) => it.id)).toContain('model:glm-5');
			// info 空 query 顶层仍仅入口行（平铺清单留在模型子视图，语义不变）
			(textBeforeCaretForAt as jest.Mock).mockReturnValue('hello @');
			await act(async () => {
				result.current.syncAtFromRich(richRoot, 'bottom');
			});
			const emptyIds = result.current.atMenuItems.map((it) => it.id);
			expect(emptyIds).toContain('models');
			expect(emptyIds).not.toContain('model:glm-5');
		} finally {
			(textBeforeCaretForAt as jest.Mock).mockReturnValue('hello @');
			jest.useRealTimers();
		}
	});
});

describe('useComposerAtMention 文件树', () => {
	const folders: YunaFolder[] = [
		{ rootKey: 'main', absPath: '/main', name: '主项目', kind: 'main' },
		{ rootKey: 'ref', absPath: '/ref', name: '参考项目', kind: 'reference' },
	];
	const rootEntries = {
		entries: [
			{ name: 'src', isDirectory: true, rel: 'src' },
			{ name: 'README.md', isDirectory: false, rel: 'README.md' },
		],
		truncated: false,
		total: 2,
	};
	const srcEntries = {
		entries: [{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }],
		truncated: false,
		total: 1,
	};
	const filesItem: AtMenuItem = {
		id: 'files',
		label: 'Files & Folders',
		insertText: '@Files',
		icon: 'folder',
		submenu: true,
	};

	beforeEach(() => {
		jest.clearAllMocks();
		(textBeforeCaretForAt as jest.Mock).mockReturnValue('hello @');
	});

	it('单项目 Files 回车直接进入根目录并加载条目', async () => {
		const listDir = jest.fn(async () => rootEntries);
		const { result } = renderAtMention(undefined, {
			folders: [folders[0]],
			listDir,
		});
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目');
		expect(listDir).toHaveBeenCalledWith('main', '');
		expect(result.current.atMenuItems.map((it) => it.id)).toEqual(
			expect.arrayContaining(['wsdirref', 'wsdir:main:src', 'wsfile:main:README.md'])
		);
	});

	it('多项目 Files 回车先进入项目列表，根右键进入根目录', async () => {
		const listDir = jest.fn(async () => rootEntries);
		const { result } = renderAtMention(undefined, { folders, listDir });
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		expect(result.current.atMenuBreadcrumb).toBe('选择项目文件夹');
		expect(result.current.atMenuItems.map((it) => it.id)).toEqual([
			'wsroot:main',
			'wsroot:ref',
		]);
		const rootItem = result.current.atMenuItems.find((it) => it.id === 'wsroot:main')!;
		await act(async () => {
			result.current.openAtSubmenu(rootItem);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目');
		expect(listDir).toHaveBeenCalledWith('main', '');
	});

	it('目录右键进入子目录，左键返回父级', async () => {
		const listDir = jest.fn(async (_rootKey: string, rel: string) =>
			rel === 'src' ? srcEntries : rootEntries
		);
		const { result, richRoot } = renderAtMention(undefined, {
			folders: [folders[0]],
			listDir,
		});
		await act(async () => {
			result.current.syncAtFromRich(richRoot, 'bottom');
		});
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		const srcItem = result.current.atMenuItems.find((it) => it.id === 'wsdir:main:src')!;
		await act(async () => {
			result.current.openAtSubmenu(srcItem);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目 / src');
		await act(async () => {
			result.current.handleAtKeyDown({
				key: 'ArrowLeft',
				preventDefault: jest.fn(),
				stopPropagation: jest.fn(),
				shiftKey: false,
			} as unknown as React.KeyboardEvent);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目');
	});

	it('文件夹回车插入目录 chip，文件回车插入文件 chip', async () => {
		const listDir = jest.fn(async () => rootEntries);
		const { result } = renderAtMention(undefined, {
			folders: [folders[0]],
			listDir,
		});
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		const srcItem = result.current.atMenuItems.find((it) => it.id === 'wsdir:main:src')!;
		await act(async () => {
			result.current.applyAtSelection(srcItem);
		});
		expect(applyFolderChipFromAtMention).toHaveBeenCalledWith(
			expect.anything(),
			'src',
			expect.any(String),
			expect.anything(),
			undefined,
			'src'
		);
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		const fileItem = result.current.atMenuItems.find(
			(it) => it.id === 'wsfile:main:README.md'
		)!;
		await act(async () => {
			result.current.applyAtSelection(fileItem);
		});
		expect(applyFileChipFromAtMention).toHaveBeenCalledWith(
			expect.anything(),
			'README.md',
			expect.any(String),
			expect.anything(),
			undefined,
			undefined
		);
	});

	it('关闭菜单重置文件树状态', async () => {
		const listDir = jest.fn(async () => rootEntries);
		const { result } = renderAtMention(undefined, {
			folders: [folders[0]],
			listDir,
		});
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目');
		await act(async () => {
			result.current.closeAtMenu();
		});
		expect(result.current.atMenuBreadcrumb).toBeNull();
	});

	it('目录内输入查询词时显示全局搜索行并可在当前项目内搜索', async () => {
		(textBeforeCaretForAt as jest.Mock).mockReturnValue('hello @src');
		const listDir = jest.fn(async () => rootEntries);
		const searchFilesInRoot = jest.fn(async () => [
			{ path: 'src/a.ts', label: 'a.ts', description: 'src/a.ts' },
		]);
		const { result, richRoot } = renderAtMention(undefined, {
			folders: [folders[0]],
			listDir,
			searchFilesInRoot,
		});
		await act(async () => {
			result.current.syncAtFromRich(richRoot, 'bottom');
		});
		await act(async () => {
			result.current.applyAtSelection(filesItem);
		});
		const more = result.current.atMenuItems.find((it) => it.id === 'wssearch-more');
		expect(more?.label).toContain('在整个项目中搜索「src」');
		await act(async () => {
			result.current.applyAtSelection(more!);
		});
		// info 等待搜索防抖与异步结果
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 80));
		});
		expect(searchFilesInRoot).toHaveBeenCalledWith('src', 'main', 30);
		expect(result.current.atMenuBreadcrumb).toBe('搜索结果 · 主项目');
		expect(result.current.atMenuItems.map((it) => it.id)).toContain('ws:src/a.ts');
		const back = result.current.atMenuItems.find((it) => it.id === 'wssearch-back')!;
		await act(async () => {
			result.current.applyAtSelection(back);
		});
		expect(result.current.atMenuBreadcrumb).toBe('主项目');
	});
});
