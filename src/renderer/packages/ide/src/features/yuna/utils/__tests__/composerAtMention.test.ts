/**
 * composerAtMention.test — @ 提及项构建契约测试
 *
 * 覆盖：静态提及项 / 电脑操作开关门控 / 浏览器引擎副标题切换 / 模型入口行门控 / 提及文案与图标
 */
import {
	buildStaticAtMenuItems,
	buildFileRootMenuItems,
	buildFileDirMenuItems,
	buildBrowserTabMenuItems,
	filterAtMenuItems,
	getAtMentionRange,
	parentDirRel,
	parseBrowserTabInfo,
	resolveAtMenuArrowNav,
	type AtMenuItem,
	type ModelAtMenuSource,
} from '../composerAtMention';
import type { YunaFolder } from '../workspaceFolders';

/** 知识库库行夹具（id 前缀 kb:，带下钻箭头） */
const kbRow: AtMenuItem = {
	id: 'kb:7',
	label: '设计文档',
	insertText: '@设计文档',
	icon: 'book',
	submenu: true,
};

describe('buildStaticAtMenuItems', () => {
	it('电脑操作开启时出现提及项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: true,
			browserExternal: false,
		});
		const item = items.find((candidate) => candidate.id === 'computer');
		expect(item?.insertText).toBe('@电脑操作');
		expect(item?.icon).toBe('computer');
	});

	it('电脑操作关闭时不出现提及项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		expect(items.find((candidate) => candidate.id === 'computer')).toBeUndefined();
	});

	it('既有静态项保持不变', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		expect(items.map((item) => item.id)).toEqual(
			expect.arrayContaining(['branch', 'browser', 'files', 'knowledge', 'past-chats']),
		);
	});

	it('内置引擎下 Browser 副标题引用内置浏览器页面', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		const item = items.find((candidate) => candidate.id === 'browser');
		expect(item?.subtitle).toBe('引用内置浏览器当前页面');
		expect(item?.insertText).toBe('@Browser');
	});

	it('外置引擎下 Browser 副标题切为外置操作语义且插入文案不变', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: true,
		});
		const item = items.find((candidate) => candidate.id === 'browser');
		expect(item?.subtitle).toBe('使用外置浏览器执行网页操作');
		expect(item?.insertText).toBe('@Browser');
	});

	it('当前会话标题存在时追加会话项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '本轮会话',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		const item = items.find((candidate) => candidate.id === 'current-thread');
		expect(item?.insertText).toBe('@Chat:本轮会话');
	});

	/** 模型数据源夹具（一个模型 + 一个角色） */
	const modelSource: ModelAtMenuSource = {
		models: [{ id: 'gpt-4o', displayName: 'GPT-4o' }],
		roleModels: { judge: 'judge-model' },
	};

	it('有模型数据源时顶层出现模型入口行（带下钻箭头）', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
			modelMenuSource: modelSource,
		});
		const item = items.find((candidate) => candidate.id === 'models');
		expect(item?.submenu).toBe(true);
		expect(item?.icon).toBe('model');
	});

	it('无模型数据源或空候选时顶层不出现模型入口行', () => {
		const noSource = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		expect(noSource.find((candidate) => candidate.id === 'models')).toBeUndefined();
		const emptySource = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
			modelMenuSource: { models: [], roleModels: {} },
		});
		expect(emptySource.find((candidate) => candidate.id === 'models')).toBeUndefined();
	});
});

describe('getAtMentionRange', () => {
	it('光标前最近的 @ 片段被识别', () => {
		expect(getAtMentionRange('hello @Bro', 10)).toEqual({ start: 6, query: 'Bro' });
	});

	it('无 @ 时返回空', () => {
		expect(getAtMentionRange('hello', 5)).toBeNull();
	});
});

describe('filterAtMenuItems', () => {
	it('按关键词过滤（命中插入文案）', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: true,
			browserExternal: false,
		});
		const filtered = filterAtMenuItems(items, '电脑');
		expect(filtered).toHaveLength(1);
		expect(filtered[0].id).toBe('computer');
	});
});

describe('resolveAtMenuArrowNav', () => {
	const knowledgeRoot: AtMenuItem = {
		id: 'knowledge',
		label: '知识库',
		insertText: '@知识库',
		icon: 'book',
	};

	it('顶层右键命中知识库根项 → 进入库列表', () => {
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: knowledgeRoot }),
		).toEqual({ kind: 'enter-knowledge' });
	});

	/** 模型入口行夹具（id models，带下钻箭头） */
	const modelsRoot: AtMenuItem = {
		id: 'models',
		label: '模型',
		insertText: '@model',
		icon: 'model',
		submenu: true,
	};

	it('顶层右键命中模型根项 → 进入模型子视图', () => {
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: modelsRoot }),
		).toEqual({ kind: 'enter-models' });
	});

	it('模型子视图左键 → 返回顶层列表', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'models' })).toEqual({
			kind: 'back',
			to: 'static',
		});
	});

	it('模型子视图右键无下一级 → 不吞键', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'models', item: modelsRoot })).toEqual({
			kind: 'none',
		});
	});

	it('库列表右键命中库行 → 下钻文档列表', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'bases', item: kbRow })).toEqual({
			kind: 'enter-submenu',
			item: kbRow,
		});
	});

	it('顶层右键命中不可下钻项 → 不吞键', () => {
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: undefined }),
		).toEqual({ kind: 'none' });
	});

	it('文档列表右键无下一级 → 不吞键', () => {
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'items', item: kbRow }),
		).toEqual({ kind: 'none' });
	});

	it('文档列表左键 → 返回库列表', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'items' })).toEqual({
			kind: 'back',
			to: 'bases',
		});
	});

	it('库列表左键 → 返回顶层列表', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'bases' })).toEqual({
			kind: 'back',
			to: 'static',
		});
	});

	it('顶层左键 → 不吞键（放行给光标移动）', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'static' })).toEqual({
			kind: 'none',
		});
	});

	it('非左右方向键 → 不处理', () => {
		expect(resolveAtMenuArrowNav({ key: 'Enter', view: 'items', item: kbRow })).toEqual({
			kind: 'none',
		});
	});
});

describe('内置浏览器页面提及', () => {
	/** Browser 根行夹具（带下钻箭头） */
	const browserRoot: AtMenuItem = {
		id: 'browser',
		label: 'Browser',
		insertText: '@Browser',
		icon: 'browser',
		submenu: true,
	};

	it('已打开页面时 Browser 行带下钻箭头，未打开时隐藏并提示', () => {
		const open = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
			browserPagesCount: 2,
		});
		expect(open.find((item) => item.id === 'browser')?.submenu).toBe(true);

		// info 未加载（页面数 undefined）：保持默认副标题且不显示下钻箭头
		const unknown = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
		});
		const unknownItem = unknown.find((item) => item.id === 'browser');
		expect(unknownItem?.submenu).toBe(false);
		expect(unknownItem?.subtitle).toBe('引用内置浏览器当前页面');

		const closed = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: false,
			browserPagesCount: 0,
		});
		const closedItem = closed.find((item) => item.id === 'browser');
		expect(closedItem?.submenu).toBe(false);
		expect(closedItem?.subtitle).toBe('内置浏览器未打开页面');

		const external = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
			browserExternal: true,
			browserPagesCount: 2,
		});
		expect(external.find((item) => item.id === 'browser')?.submenu).toBe(false);
	});

	it('右键仅内置且已打开页面时进入页面列表，左键返回', () => {
		expect(resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: browserRoot })).toEqual({
			kind: 'enter-browser',
		});
		const noSubmenu: AtMenuItem = { ...browserRoot, submenu: false };
		expect(resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: noSubmenu })).toEqual({
			kind: 'none',
		});
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'browser-pages' })).toEqual({
			kind: 'back',
			to: 'static',
		});
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'browser-pages', item: browserRoot })
		).toEqual({ kind: 'none' });
	});

	it('解析新回执 activeTab/tabs 并标记当前页', () => {
		const info = parseBrowserTabInfo({
			ok: true,
			tab: {
				activeTab: { url: 'https://b.example', title: 'B' },
				tabs: [
					{ id: 'a', url: 'https://a.example', title: 'A', isActive: false },
					{ id: 'b', url: 'https://b.example', title: 'B', isActive: true },
				],
			},
		});
		expect(info.activeUrl).toBe('https://b.example');
		expect(info.activeTitle).toBe('B');
		expect(info.tabs).toHaveLength(2);
		const items = buildBrowserTabMenuItems(info.tabs);
		expect(items.map((item) => item.id)).toEqual(['browsertab:a', 'browsertab:b']);
		expect(items[1].insertText).toBe('@Browser');
		expect(items[1].subtitle).toBe('https://b.example · 当前页面');
	});

	it('解析旧回执 url/title 形状', () => {
		const info = parseBrowserTabInfo({ ok: true, tab: { url: 'https://old.example', title: 'Old' } });
		expect(info.activeUrl).toBe('https://old.example');
		expect(info.activeTitle).toBe('Old');
		expect(info.tabs).toEqual([]);
	});

	it('无回执或失败时返回空', () => {
		expect(parseBrowserTabInfo(undefined)).toEqual({ activeUrl: '', activeTitle: '', tabs: [] });
		expect(parseBrowserTabInfo({ ok: false })).toEqual({ activeUrl: '', activeTitle: '', tabs: [] });
	});
});

describe('文件树菜单构建与导航', () => {
	const folders: YunaFolder[] = [
		{ rootKey: 'main', absPath: 'D:/code/main', name: '主项目', kind: 'main' },
		{ rootKey: 'D:/code/ref', absPath: 'D:/code/ref', name: '参考项目', kind: 'reference' },
		{
			rootKey: 'D:/code/missing',
			absPath: 'D:/code/missing',
			name: '失联项目',
			kind: 'reference',
			exists: false,
		},
	];

	it('项目根行主项目优先且失联根置灰', () => {
		const items = buildFileRootMenuItems(folders);
		expect(items.map((item) => item.fileNode?.rootKey)).toEqual([
			'main',
			'D:/code/ref',
			'D:/code/missing',
		]);
		expect(items[0]?.submenu).toBe(true);
		expect(items[2]?.disabled).toBe(true);
		expect(items[2]?.submenu).toBe(false);
	});

	it('目录行包含当前文件夹引用、上级与文件/目录', () => {
		const items = buildFileDirMenuItems({
			rootKey: 'main',
			rootName: '主项目',
			rel: 'src',
			entries: [
				{ name: 'components', isDirectory: true, rel: 'src/components' },
				{ name: 'index.ts', isDirectory: false, rel: 'src/index.ts' },
			],
		});
		expect(items.map((item) => item.id)).toEqual([
			'wsdirref',
			'wsdirup',
			'wsdir:main:src/components',
			'wsfile:main:src/index.ts',
		]);
		expect(items[2]?.submenu).toBe(true);
		expect(items[2]?.fileNode).toMatchObject({
			kind: 'dir',
			rootKey: 'main',
			rel: 'src/components',
		});
	});

	it('父级路径计算', () => {
		expect(parentDirRel('src/components/a')).toBe('src/components');
		expect(parentDirRel('src')).toBe('');
		expect(parentDirRel('')).toBe('');
	});

	it('Files 右键进入文件树，根/目录右键下钻，左键回退', () => {
		const filesItem: AtMenuItem = {
			id: 'files',
			label: 'Files',
			insertText: '@Files',
			icon: 'folder',
		};
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'static', item: filesItem })
		).toEqual({ kind: 'enter-files' });
		const rootItem = buildFileRootMenuItems(folders)[0]!;
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'file-roots', item: rootItem })
		).toEqual({ kind: 'enter-file-root', item: rootItem });
		const dirItem = buildFileDirMenuItems({
			rootKey: 'main',
			rootName: '主项目',
			rel: '',
			entries: [{ name: 'src', isDirectory: true, rel: 'src' }],
		}).find((item) => item.id === 'wsdir:main:src')!;
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'file-dir', item: dirItem })
		).toEqual({ kind: 'enter-file-dir', item: dirItem });
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'file-dir', item: dirItem })
		).toEqual({ kind: 'file-back' });
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'file-roots' })).toEqual({
			kind: 'exit-files',
		});
		expect(resolveAtMenuArrowNav({ key: 'ArrowLeft', view: 'file-search' })).toEqual({
			kind: 'file-back',
		});
	});

	it('失联根与不可下钻行右键不吞键', () => {
		const missingRoot = buildFileRootMenuItems(folders)[2]!;
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'file-roots', item: missingRoot })
		).toEqual({ kind: 'none' });
		const refItem = buildFileDirMenuItems({
			rootKey: 'main',
			rootName: '主项目',
			rel: '',
			entries: [],
		})[0]!;
		expect(
			resolveAtMenuArrowNav({ key: 'ArrowRight', view: 'file-dir', item: refItem })
		).toEqual({ kind: 'none' });
	});
});
