/**
 * useComposerAtMention 知识库文案 i18n 测试（债务：硬编码中文进语言包）：
 * 三处文案（返回库列表 / 库列表面包屑 / 文档列表面包屑）键驱动：
 * 默认无 Provider 走中文回退；I18nProvider en 下输出英文；'{{name}} · 文档' 整键插值。
 */
import type { ReactNode } from 'react';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { I18nProvider, useI18n } from '../../i18n/I18nContext';
import { useComposerAtMention, type AtComposerSlot } from '../useComposerAtMention';
import type { WorkspaceFileSearchResult } from '../useWorkspaceManager';

/** mock 知识库 API（hook 内 useRequest，测试不真发请求） */
jest.mock('../../apis/knowledgeBase', () => ({
	useKnowledgeBaseList: jest.fn(),
	useKnowledgeItemSearch: jest.fn(),
}));

/** 切断重编译链（react-dom/server 在 ts-jest 下不可达）；文本探针返回含 @ 片段模拟输入框 */
jest.mock('../../utils/composerRichDom', () => ({
	applyFileChipFromAtMention: jest.fn(),
	applyKnowledgeBaseChipFromAtMention: jest.fn(),
	applyKnowledgeItemChipFromAtMention: jest.fn(),
	insertKnowledgeBaseChipAtEnd: jest.fn(),
	removeKnowledgeBaseChip: jest.fn(() => false),
	applyStaticMentionInsert: jest.fn(),
	getCaretRectFromRichRoot: jest.fn(() => null),
	readSegmentsFromRoot: jest.fn(() => []),
	textBeforeCaretForAt: jest.fn(() => 'hello @'),
}));

import { useKnowledgeBaseList, useKnowledgeItemSearch } from '../../apis/knowledgeBase';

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

/** 渲染被测 hook（最小 opts；bottom 富文本根挂真实节点供 getRich 取用） */
function renderAtMention(wrapper?: (props: { children: ReactNode }) => ReactNode) {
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
});
