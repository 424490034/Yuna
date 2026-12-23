/**
 * 共享会话只读视图：空状态、快照渲染、增量去重与重同步重建。
 */
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { CollabHostFrame, CollabMessageEntry } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { CollabSharedSessionView } from '../../../../../../../../agent-chat/src/components/settings/collab/CollabSharedSessionView';
import { sha256Hex } from '../../../../../../../../agent-chat/src/components/settings/collab/digestCore';
import {
	applyCollabFrame,
	applyCollabFrames,
	createCollabStreamState,
	toMessageViews,
} from '../../../../../../../../agent-chat/src/components/settings/collab/collabStreamModel';

/** 构造欢迎帧 */
function welcomeFrame(roomId = 'room_1', seq = 0, entries: CollabMessageEntry[] = []): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq,
		t: 'welcome',
		roomId,
		entryCount: entries.length,
		snapshotDigest: sha256Hex(JSON.stringify(entries)),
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
		digest: sha256Hex(JSON.stringify(entries)),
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

/** 构造宿主等待输入状态帧 */
function stateFrame(waiting?: { inputKind: 'approval' | 'ask' | 'dialog'; waitingTitle: string }): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq: 1,
		t: 'state',
		participants: 2,
		scope: 'session',
		...(waiting ? { inputRequired: true, inputKind: waiting.inputKind, waitingTitle: waiting.waitingTitle } : {}),
	};
}

describe('CollabSharedSessionView', () => {
	it('mirrors the host waiting input kind and title to the guest', () => {
		renderView([
			welcomeFrame('room_1', 0, []),
			snapshotFrame([]),
			stateFrame({ inputKind: 'approval', waitingTitle: 'write_file' }),
		]);
		expect(screen.getByText(/宿主正在等待权限审批/)).toBeInTheDocument();
		expect(screen.getByText(/write_file/)).toBeInTheDocument();
	});

	it('hides the waiting hint once the host settles it', () => {
		renderView([welcomeFrame('room_1', 0, []), snapshotFrame([]), stateFrame()]);
		expect(screen.queryByText(/宿主正在等待/)).not.toBeInTheDocument();
	});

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
		const entries: CollabMessageEntry[] = [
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
		];
		renderView([welcomeFrame('room_1', 0, entries), snapshotFrame(entries)]);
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
		const oldEntries: CollabMessageEntry[] = [{ id: 'old', kind: 'message', role: 'user', content: '旧内容' }];
		let state = applyCollabFrames(createCollabStreamState(), [
			welcomeFrame('room_1', 0, oldEntries),
			snapshotFrame(oldEntries),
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
		const newEntries: CollabMessageEntry[] = [{ id: 'new', kind: 'message', role: 'assistant', content: '新内容' }];
		state = applyCollabFrames(state, [welcomeFrame('room_1', 6, newEntries), snapshotFrame(newEntries)]);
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

	it('renders reasoning, structured tool result and compaction records', () => {
		const entries: CollabMessageEntry[] = [
			{
				id: 'm1',
				kind: 'message',
				role: 'assistant',
				blocks: [{ type: 'thinking', text: '先分析需求' }],
			},
			{
				id: 'c1',
				kind: 'compaction',
				blocks: [{ type: 'compaction', summary: '历史对话摘要', tokensBefore: 1200 }],
			},
			{
				id: 'm2',
				kind: 'message',
				role: 'assistant',
				blocks: [
					{ type: 'tool-call', toolCallId: 'tu-1', toolName: 'read', input: { path: 'a.ts' } },
					{ type: 'tool-result', toolCallId: 'tu-1', toolName: 'read', output: { type: 'text', text: '读取完成' } },
				],
			},
		];
		renderView([welcomeFrame('room_1', 0, entries), snapshotFrame(entries)]);
		expect(screen.getByText('推理')).toBeInTheDocument();
		expect(screen.getByText('先分析需求')).toBeInTheDocument();
		expect(screen.getByText('上下文压缩')).toBeInTheDocument();
		expect(screen.getByText('历史对话摘要')).toBeInTheDocument();
		expect(screen.getByText('调用 read')).toBeInTheDocument();
		expect(screen.getByText('结果 read')).toBeInTheDocument();
		expect(screen.getByText(/读取完成/)).toBeInTheDocument();
	});

	it('discards untrusted content when the snapshot digest mismatches', () => {
		const entries: CollabMessageEntry[] = [{ id: 'm1', kind: 'message', role: 'user', content: '不可信内容' }];
		const validChunk = snapshotFrame(entries) as Extract<CollabHostFrame, { t: 'snapshot-chunk' }>;
		const broken: CollabHostFrame = {
			...validChunk,
			digest: '0'.repeat(64),
		};
		const state = applyCollabFrames(createCollabStreamState(), [
			welcomeFrame('room_1', 0, entries),
			broken,
		]);
		expect(toMessageViews(state)).toHaveLength(0);
		expect(state.error?.code).toBe('digest-mismatch');
		render(
			<I18nProvider>
				<CollabSharedSessionView state={state} connection="connected" guests={[]} onReconnect={() => undefined} />
			</I18nProvider>,
		);
		expect(screen.getByText('快照摘要校验失败，已丢弃不可信内容。')).toBeInTheDocument();
		expect(screen.queryByText('不可信内容')).not.toBeInTheDocument();
	});
});
