/**
 * 共享会话只读视图：空状态、快照渲染、增量去重与重同步重建。
 */
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../i18n';
import type { CollabHostFrame, CollabMessageEntry } from '../../../../types/collabTypes';
import { CollabSharedSessionView } from '../CollabSharedSessionView';
import {
	applyCollabFrame,
	applyCollabFrames,
	createCollabStreamState,
	toMessageViews,
} from '../collabStreamModel';

/** 构造欢迎帧 */
function welcomeFrame(roomId = 'room_1', seq = 0): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'welcome',
		roomId,
		entryCount: 0,
		snapshotDigest: 'a'.repeat(64),
		readOnly: true,
		displayName: 'guest',
		baseSeq: 1,
	};
}

/** 构造单块快照 */
function snapshotFrame(entries: CollabMessageEntry[]): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq: 0,
		t: 'snapshot-chunk',
		chunkIndex: 0,
		chunkCount: 1,
		entries,
		digest: 'b'.repeat(64),
		final: true,
	};
}

/** 渲染视图 */
function renderView(frames: CollabHostFrame[]) {
	const state = applyCollabFrames(createCollabStreamState(), frames);
	return render(
		<I18nProvider>
			<CollabSharedSessionView state={state} connection="connected" guests={[]} onReconnect={() => undefined} />
		</I18nProvider>,
	);
}

describe('CollabSharedSessionView', () => {
	it('renders the empty state before any snapshot arrives', () => {
		render(
			<I18nProvider>
				<CollabSharedSessionView
					state={createCollabStreamState()}
					connection="connected"
					guests={[]}
					onReconnect={() => undefined}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('还没有收到共享内容')).toBeInTheDocument();
	});

	it('renders snapshot text, code blocks and image metadata', () => {
		renderView([
			welcomeFrame(),
			snapshotFrame([
				{
					id: 'm1',
					kind: 'message',
					role: 'user',
					content: '请帮我看看 ```ts\nconst a = 1;\n```',
				},
				{
					id: 'm2',
					kind: 'message',
					role: 'tool',
					blocks: [
						{ type: 'tool-result', toolCallId: 'c1', toolName: 'read', output: '文件内容' },
						{ type: 'image', mediaType: 'image/png', data: 'aGVsbG8=' },
					],
				},
			]),
		]);
		expect(screen.getByText('用户')).toBeInTheDocument();
		expect(screen.getByText('工具')).toBeInTheDocument();
		expect(screen.getByText(/const a = 1;/)).toBeInTheDocument();
		expect(screen.getByText(/内容不展示/)).toBeInTheDocument();
		expect(screen.queryByText('aGVsbG8=')).not.toBeInTheDocument();
	});

	it('deduplicates repeated increments and buffers out-of-order ops', () => {
		const state = applyCollabFrames(createCollabStreamState(), [
			welcomeFrame(),
			snapshotFrame([]),
			{
				v: 1,
				sessionId: 'thread-1',
				seq: 2,
				t: 'op',
				op: { seq: 2, kind: 'entry-append', entryId: 'm2', entry: { id: 'm2', kind: 'message', role: 'assistant', content: '二' } },
			},
			{
				v: 1,
				sessionId: 'thread-1',
				seq: 1,
				t: 'op',
				op: { seq: 1, kind: 'entry-append', entryId: 'm1', entry: { id: 'm1', kind: 'message', role: 'user', content: '一' } },
			},
			{
				v: 1,
				sessionId: 'thread-1',
				seq: 1,
				t: 'op',
				op: { seq: 1, kind: 'entry-append', entryId: 'm1', entry: { id: 'm1', kind: 'message', role: 'user', content: '一' } },
			},
		]);
		const views = toMessageViews(state);
		expect(views).toHaveLength(2);
		expect(views.map(view => view.key)).toEqual(['m1', 'm2']);
	});

	it('rebuilds from the new snapshot after a resync', () => {
		let state = applyCollabFrames(createCollabStreamState(), [
			welcomeFrame(),
			snapshotFrame([{ id: 'old', kind: 'message', role: 'user', content: '旧内容' }]),
		]);
		expect(toMessageViews(state)).toHaveLength(1);
		state = applyCollabFrame(state, {
			v: 1,
			sessionId: 'thread-1',
			seq: 5,
			t: 'error',
			code: 'resync-required',
			message: '需要重同步',
			resync: true,
		});
		expect(toMessageViews(state)).toHaveLength(0);
		state = applyCollabFrames(state, [
			welcomeFrame('room_1', 6),
			snapshotFrame([{ id: 'new', kind: 'message', role: 'assistant', content: '新内容' }]),
		]);
		const views = toMessageViews(state);
		expect(views).toHaveLength(1);
		expect(views[0].key).toBe('new');
		render(
			<I18nProvider>
				<CollabSharedSessionView state={state} connection="connected" guests={[]} onReconnect={() => undefined} />
			</I18nProvider>,
		);
		expect(screen.getByText('新内容')).toBeInTheDocument();
		expect(screen.queryByText('旧内容')).not.toBeInTheDocument();
	});
});
