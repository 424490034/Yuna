/**
 * explorerUndoJournal 单测 — 入栈/撤销/重做/容量淘汰/清空/重入保护/订阅通知。
 */

import {
	canRedoExplorerAction,
	canUndoExplorerAction,
	clearExplorerUndoJournal,
	getExplorerUndoJournalSnapshot,
	peekExplorerRedoEntry,
	peekExplorerUndoEntry,
	pushExplorerUndoEntry,
	redoExplorerAction,
	subscribeExplorerUndoJournal,
	undoExplorerAction,
} from '../../../../../../agent-chat/src/explorer/explorerUndoJournal';

/** 构造日志条目（undo/redo 为可替换的 jest 桩） */
function makeEntry(label: string, undoResult = true, redoResult = true) {
	return {
		kind: 'create' as const,
		rootKey: 'rk',
		label,
		undo: jest.fn(async () => undoResult),
		redo: jest.fn(async () => redoResult),
	};
}

beforeEach(() => {
	clearExplorerUndoJournal();
});

describe('explorerUndoJournal', () => {
	it('入栈后可撤销，撤销成功后进入重做栈', async () => {
		const entry = makeEntry('新建 a.ts');
		pushExplorerUndoEntry(entry);
		expect(peekExplorerUndoEntry()).not.toBeNull();
		expect(peekExplorerRedoEntry()).toBeNull();
		expect(peekExplorerUndoEntry()?.label).toBe('新建 a.ts');

		const outcome = await undoExplorerAction();
		expect(outcome).toEqual({ status: 'done', label: '新建 a.ts' });
		expect(entry.undo).toHaveBeenCalledTimes(1);
		expect(peekExplorerUndoEntry()).toBeNull();
		expect(peekExplorerRedoEntry()).not.toBeNull();
	});

	it('重做成功后回到撤销栈', async () => {
		const entry = makeEntry('重命名 b.ts');
		pushExplorerUndoEntry(entry);
		await undoExplorerAction();
		const outcome = await redoExplorerAction();
		expect(outcome).toEqual({ status: 'done', label: '重命名 b.ts' });
		expect(entry.redo).toHaveBeenCalledTimes(1);
		expect(peekExplorerUndoEntry()).not.toBeNull();
		expect(peekExplorerRedoEntry()).toBeNull();
	});

	it('新操作写入时清空重做栈', async () => {
		pushExplorerUndoEntry(makeEntry('第一次'));
		await undoExplorerAction();
		expect(peekExplorerRedoEntry()).not.toBeNull();
		pushExplorerUndoEntry(makeEntry('第二次'));
		expect(peekExplorerRedoEntry()).toBeNull();
		expect(peekExplorerUndoEntry()?.label).toBe('第二次');
	});

	it('容量上限 20：超出后淘汰最旧条目', async () => {
		for (let i = 0; i < 25; i++) {
			pushExplorerUndoEntry(makeEntry(`条目${i}`));
		}
		const labels: string[] = [];
		for (let i = 0; i < 20; i++) {
			const outcome = await undoExplorerAction();
			labels.push(outcome.label ?? '');
		}
		// 后进先出：条目24 → 条目5，最旧的条目0~4被淘汰
		expect(labels[0]).toBe('条目24');
		expect(labels[19]).toBe('条目5');
		expect(await undoExplorerAction()).toEqual({ status: 'empty' });
	});

	it('撤销失败：条目留在撤销栈且不进入重做栈', async () => {
		const failed = makeEntry('失败条目', false);
		pushExplorerUndoEntry(failed);
		const outcome = await undoExplorerAction();
		expect(outcome).toEqual({ status: 'failed', label: '失败条目' });
		expect(peekExplorerUndoEntry()).not.toBeNull();
		expect(peekExplorerRedoEntry()).toBeNull();
		// 重试成功后可正常出栈
		failed.undo.mockResolvedValueOnce(true);
		expect((await undoExplorerAction()).status).toBe('done');
	});

	it('重做失败：条目留在重做栈', async () => {
		const entry = makeEntry('重做失败', true, false);
		pushExplorerUndoEntry(entry);
		await undoExplorerAction();
		const outcome = await redoExplorerAction();
		expect(outcome).toEqual({ status: 'failed', label: '重做失败' });
		expect(peekExplorerRedoEntry()).not.toBeNull();
	});

	it('执行异常按失败处理并还原条目', async () => {
		const entry = makeEntry('异常条目');
		entry.undo.mockRejectedValueOnce(new Error('boom'));
		pushExplorerUndoEntry(entry);
		const outcome = await undoExplorerAction();
		expect(outcome.status).toBe('failed');
		expect(peekExplorerUndoEntry()).not.toBeNull();
	});

	it('重入保护：执行中再次撤销返回 busy 且只执行一次', async () => {
		/** 手动控制的挂起句柄 */
		let release: (value: boolean) => void = () => undefined;
		const entry = makeEntry('慢操作');
		entry.undo.mockImplementationOnce(
			() =>
				new Promise<boolean>((resolve) => {
					release = resolve;
				})
		);
		pushExplorerUndoEntry(entry);

		const first = undoExplorerAction();
		expect(await undoExplorerAction()).toEqual({ status: 'busy' });
		release(true);
		expect((await first).status).toBe('done');
		expect(entry.undo).toHaveBeenCalledTimes(1);
	});

	it('执行期间写入被丢弃（避免破坏栈一致性）', async () => {
		/** 手动控制的挂起句柄 */
		let release: (value: boolean) => void = () => undefined;
		const entry = makeEntry('慢操作');
		entry.undo.mockImplementationOnce(
			() =>
				new Promise<boolean>((resolve) => {
					release = resolve;
				})
		);
		pushExplorerUndoEntry(entry);
		const running = undoExplorerAction();
		pushExplorerUndoEntry(makeEntry('并发写入'));
		release(true);
		await running;
		// 并发写入被丢弃，撤销栈为空（仅慢操作进入重做栈）
		expect(peekExplorerUndoEntry()).toBeNull();
		expect(peekExplorerRedoEntry()).not.toBeNull();
	});

	it('clear 清空双栈', async () => {
		pushExplorerUndoEntry(makeEntry('条目'));
		await undoExplorerAction();
		expect(peekExplorerRedoEntry()).not.toBeNull();
		clearExplorerUndoJournal();
		expect(peekExplorerUndoEntry()).toBeNull();
		expect(peekExplorerRedoEntry()).toBeNull();
	});

	it('空栈撤销/重做返回 empty', async () => {
		expect(await undoExplorerAction()).toEqual({ status: 'empty' });
		expect(await redoExplorerAction()).toEqual({ status: 'empty' });
	});
});

describe('日志快照与订阅', () => {
	it('空栈快照不可撤销/重做', () => {
		const snapshot = getExplorerUndoJournalSnapshot();
		expect(snapshot).toMatchObject({ canUndo: false, canRedo: false, undoCount: 0, redoCount: 0 });
		expect(canUndoExplorerAction()).toBe(false);
		expect(canRedoExplorerAction()).toBe(false);
	});

	it('入栈后快照带栈顶标签与数量', async () => {
		pushExplorerUndoEntry(makeEntry('新建 a.ts'));
		expect(getExplorerUndoJournalSnapshot()).toMatchObject({
			canUndo: true,
			canRedo: false,
			undoCount: 1,
			undoLabel: '新建 a.ts',
		});
		await undoExplorerAction();
		expect(getExplorerUndoJournalSnapshot()).toMatchObject({
			canUndo: false,
			canRedo: true,
			redoLabel: '新建 a.ts',
		});
	});

	it('订阅在入栈/撤销/重做/清空时收到通知，取消订阅后不再通知', async () => {
		const listener = jest.fn();
		const unsubscribe = subscribeExplorerUndoJournal(listener);
		pushExplorerUndoEntry(makeEntry('条目'));
		await undoExplorerAction();
		await redoExplorerAction();
		clearExplorerUndoJournal();
		expect(listener).toHaveBeenCalledTimes(4);
		unsubscribe();
		pushExplorerUndoEntry(makeEntry('取消订阅后'));
		expect(listener).toHaveBeenCalledTimes(4);
	});

	it('撤销失败也发布快照（条目还原后仍可撤销）', async () => {
		const listeners = jest.fn();
		const unsubscribe = subscribeExplorerUndoJournal(listeners);
		pushExplorerUndoEntry(makeEntry('失败条目', false));
		await undoExplorerAction();
		expect(canUndoExplorerAction()).toBe(true);
		expect(canRedoExplorerAction()).toBe(false);
		unsubscribe();
	});
});
