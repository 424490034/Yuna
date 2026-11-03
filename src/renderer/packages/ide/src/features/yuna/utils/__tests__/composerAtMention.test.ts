/**
 * composerAtMention.test — @ 提及项构建契约测试
 *
 * 覆盖：静态提及项 / 电脑操作开关门控 / 浏览器引擎副标题切换 / 模型入口行门控 / 提及文案与图标
 */
import {
	buildStaticAtMenuItems,
	filterAtMenuItems,
	getAtMentionRange,
	resolveAtMenuArrowNav,
	type AtMenuItem,
	type ModelAtMenuSource,
} from '../composerAtMention';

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
