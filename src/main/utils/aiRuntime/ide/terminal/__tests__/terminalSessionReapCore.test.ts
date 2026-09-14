/**
 * terminalSessionReapCore 测试 — 孤儿会话判定（无存活订阅者即孤儿）
 */
import { selectOrphanTerminalSessionIds, type TerminalSessionReapView } from '../terminalSessionReapCore';

/** 构造订阅者视图（可指定销毁状态） */
function makeSubscriber(destroyed = false): { isDestroyed(): boolean } {
	return { isDestroyed: () => destroyed };
}

/** 构造会话判定视图 */
function makeView(id: string, subscribers: { isDestroyed(): boolean }[]): TerminalSessionReapView {
	return { id, subscribers };
}

describe('selectOrphanTerminalSessionIds 孤儿会话判定', () => {
	it('无订阅者会话判定为孤儿', () => {
		const ids = selectOrphanTerminalSessionIds([makeView('a', [])]);
		expect(ids).toEqual(['a']);
	});

	it('全部订阅者已销毁的会话判定为孤儿', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('a', [makeSubscriber(true), makeSubscriber(true)]),
		]);
		expect(ids).toEqual(['a']);
	});

	it('存在存活订阅者的会话保留', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('a', [makeSubscriber(true), makeSubscriber(false)]),
		]);
		expect(ids).toEqual([]);
	});

	it('混合场景：仅孤儿被回收，且保持输入顺序', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('keep-1', [makeSubscriber(false)]),
			makeView('kill-1', []),
			makeView('kill-2', [makeSubscriber(true)]),
			makeView('keep-2', [makeSubscriber(true), makeSubscriber(false)]),
		]);
		expect(ids).toEqual(['kill-1', 'kill-2']);
	});

	it('空会话表返回空列表', () => {
		expect(selectOrphanTerminalSessionIds([])).toEqual([]);
	});
});
