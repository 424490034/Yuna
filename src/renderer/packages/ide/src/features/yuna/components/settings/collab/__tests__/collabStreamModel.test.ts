/**
 * 共享会话流模型：重同步窗口内的增量保留与旧缓冲裁剪。
 */
import type { CollabHostFrame, CollabMessageEntry } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { sha256Hex } from '../../../../../../../../agent-chat/src/components/settings/collab/digestCore';
import {
	applyCollabFrame,
	createCollabStreamState,
	toMessageViews,
} from '../../../../../../../../agent-chat/src/components/settings/collab/collabStreamModel';

/** 构造消息条目 */
function makeEntry(id: string, content: string): CollabMessageEntry {
	return { id, kind: 'message', role: 'assistant', content };
}

/** 构造欢迎帧 */
function makeWelcome(seq: number, entries: CollabMessageEntry[]): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'welcome',
		roomId: 'room_1',
		entryCount: entries.length,
		snapshotDigest: sha256Hex(JSON.stringify(entries)),
		readOnly: true,
		displayName: 'guest',
		baseSeq: 1,
	};
}

/** 构造单块快照帧 */
function makeSnapshot(entries: CollabMessageEntry[]): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq: 0,
		t: 'snapshot-chunk',
		chunkIndex: 0,
		chunkCount: 1,
		entries,
		digest: sha256Hex(JSON.stringify(entries)),
		final: true,
	};
}

/** 构造增量帧 */
function makeOp(seq: number, entry: CollabMessageEntry): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'op',
		op: { seq, kind: 'entry-append', entryId: entry.id, entry },
	};
}

/** 构造重同步错误帧 */
function makeResyncError(seq: number): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'error',
		code: 'resync-required',
		message: '需要重同步',
		resync: true,
	};
}

/** 构造状态帧 */
function makeState(seq: number, waiting?: { inputKind: 'approval' | 'ask' | 'dialog'; waitingTitle: string }): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'state',
		participants: 2,
		scope: 'session',
		...(waiting ? { inputRequired: true, inputKind: waiting.inputKind, waitingTitle: waiting.waitingTitle } : {}),
	};
}

describe('collabStreamModel host waiting input', () => {
	it('records the host waiting kind and title from a state frame', () => {
		const state = applyCollabFrame(
			createCollabStreamState(),
			makeState(1, { inputKind: 'approval', waitingTitle: 'write_file' }),
		);
		expect(state.inputRequired).toBe(true);
		expect(state.inputKind).toBe('approval');
		expect(state.waitingTitle).toBe('write_file');
	});

	it('clears the waiting input once the host settles it', () => {
		let state = applyCollabFrame(
			createCollabStreamState(),
			makeState(1, { inputKind: 'ask', waitingTitle: '确认执行' }),
		);
		state = applyCollabFrame(state, makeState(2));
		expect(state.inputRequired).toBe(false);
		expect(state.inputKind).toBeNull();
		expect(state.waitingTitle).toBe('');
	});
});

describe('collabStreamModel resync window', () => {
	it('keeps increments that arrive before the welcome snapshot point', () => {
		const baseEntries = [makeEntry('m1', '一'), makeEntry('m2', '二'), makeEntry('m3', '三')];
		const lateEntry = makeEntry('m4', '四');
		let state = applyCollabFrame(createCollabStreamState(), makeResyncError(3));
		state = applyCollabFrame(state, makeOp(4, lateEntry));
		expect(state.pending.has(4)).toBe(true);

		state = applyCollabFrame(state, makeWelcome(3, baseEntries));
		expect(state.pending.has(4)).toBe(true);

		state = applyCollabFrame(state, makeSnapshot(baseEntries));
		expect(state.lastSeq).toBe(4);
		expect(state.pending.size).toBe(0);
		expect(toMessageViews(state).map(view => view.key)).toEqual(['m1', 'm2', 'm3', 'm4']);
	});

	it('trims pending increments already covered by the welcome seq', () => {
		const snapshotEntries = [makeEntry('m1', '一')];
		let state = applyCollabFrame(createCollabStreamState(), makeResyncError(5));
		state = applyCollabFrame(state, makeOp(2, makeEntry('stale', '旧增量')));
		expect(state.pending.has(2)).toBe(true);

		state = applyCollabFrame(state, makeWelcome(5, snapshotEntries));
		expect(state.pending.size).toBe(0);

		state = applyCollabFrame(state, makeSnapshot(snapshotEntries));
		expect(state.lastSeq).toBe(5);
		expect(toMessageViews(state).map(view => view.key)).toEqual(['m1']);
	});

	it('buffers increments arriving between welcome and snapshot', () => {
		const snapshotEntries = [makeEntry('m1', '一')];
		const lateEntry = makeEntry('m2', '二');
		let state = applyCollabFrame(createCollabStreamState(), makeWelcome(1, snapshotEntries));
		state = applyCollabFrame(state, makeOp(2, lateEntry));
		// info 快照未落地前增量只入缓冲，不能直接写 entries
		expect(state.entries).toEqual([]);
		expect(state.pending.has(2)).toBe(true);

		state = applyCollabFrame(state, makeSnapshot(snapshotEntries));
		expect(state.lastSeq).toBe(2);
		expect(state.pending.size).toBe(0);
		expect(toMessageViews(state).map(view => view.key)).toEqual(['m1', 'm2']);
	});
});
