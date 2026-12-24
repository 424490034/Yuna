import {
	loadSideTabs,
	saveSideTabs,
	setSkipDeleteConfirm,
	shouldSkipDeleteConfirm,
} from '../../../../../../agent-chat/src/utils/sideConversationStorage';
import type { SideTabStateByParent } from '../../../../../../agent-chat/src/types/threadTypes';
import { resetLocalStoreForTests } from '../../../../../../agent-chat/src/utils/localStore';

/** 空的侧边对话状态 */
const emptyState = (): SideTabStateByParent => ({ tabsByParent: {}, activeByParent: {} });

/** 构造示例 Tab */
const tab = (threadId: string, title: string) => ({ threadId, title, createdAt: 1700000000000 });

describe('sideConversationStorage', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('save 后 load 返回同构数据', () => {
		const state: SideTabStateByParent = {
			tabsByParent: { 'p1': [tab('s1', '侧边一'), tab('s2', '侧边二')] },
			activeByParent: { 'p1': 's2' },
		};
		saveSideTabs(state);
		expect(loadSideTabs()).toEqual(state);
	});

	it('未写入时返回空结构', () => {
		expect(loadSideTabs()).toEqual(emptyState());
	});

	it('坏数据容错：非对象或字段缺失时返回空结构', () => {
		saveSideTabs(undefined as unknown as SideTabStateByParent);
		expect(loadSideTabs()).toEqual(emptyState());
		saveSideTabs({ tabsByParent: null, activeByParent: undefined } as unknown as SideTabStateByParent);
		expect(loadSideTabs()).toEqual(emptyState());
	});

	it('坏数据容错：tabs 数组元素缺 threadId 的条目被丢弃', () => {
		saveSideTabs({
			tabsByParent: { 'p1': [tab('s1', 'ok'), { title: 'bad' } as never] },
			activeByParent: { 'p1': 's1' },
		});
		const loaded = loadSideTabs();
		expect(loaded.tabsByParent['p1']).toHaveLength(1);
		expect(loaded.tabsByParent['p1'][0].threadId).toBe('s1');
	});

	it('skip-confirm 开关读写往返', () => {
		expect(shouldSkipDeleteConfirm()).toBe(false);
		setSkipDeleteConfirm(true);
		expect(shouldSkipDeleteConfirm()).toBe(true);
		setSkipDeleteConfirm(false);
		expect(shouldSkipDeleteConfirm()).toBe(false);
	});

	it('skip-confirm 坏值容错为 false', () => {
		setSkipDeleteConfirm('yes' as unknown as boolean);
		expect(shouldSkipDeleteConfirm()).toBe(false);
	});
});
