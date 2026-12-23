/**
 * 渲染层 collab 流模型对 v3 写令牌/追问帧的处理：不忽略、不泄露令牌、追问按序去重。
 */
import type { CollabFollowUpFrame, CollabHostFrame } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { applyCollabFrame, createCollabStreamState } from '../../../../../../../../agent-chat/src/components/settings/collab/collabStreamModel';

/** 构造 v3 写令牌帧 */
function writeTokenFrame(token: string): CollabHostFrame {
	return { v: 3, sessionId: 'thread-1', seq: 1, t: 'write-token', token };
}

/** 构造 v3 欢迎帧 */
function welcomeFrame(options?: { protocolVersion?: number; writeTokenRequired?: boolean }): CollabHostFrame {
	return {
		v: 1,
		sessionId: 'thread-1',
		seq: 0,
		t: 'welcome',
		roomId: 'room_1',
		entryCount: 0,
		snapshotDigest: '0'.repeat(64),
		readOnly: true,
		displayName: 'guest',
		baseSeq: 1,
		...(options ?? {}),
	};
}

/** 构造 v3 追问帧 */
function followUpFrame(followUpId: string, seq: number): CollabFollowUpFrame {
	return {
		v: 3,
		sessionId: 'thread-1',
		seq,
		t: 'follow-up',
		followUpId,
		text: `追问 ${followUpId}`,
		createdAt: 1_000,
		expiresAt: 60_000,
	};
}

describe('collabStreamModel v3 frames', () => {
	it('写令牌帧只记录写权限，不把令牌写入流状态', () => {
		const state = applyCollabFrame(createCollabStreamState(), writeTokenFrame('secret-token'));
		expect(state.writeAccessGranted).toBe(true);
		expect(JSON.stringify(state)).not.toContain('secret-token');
	});

	it('欢迎帧记录 v3 协商结果与宿主写权限要求', () => {
		const state = applyCollabFrame(
			createCollabStreamState(),
			welcomeFrame({ protocolVersion: 3, writeTokenRequired: true }),
		);
		expect(state.protocolVersion).toBe(3);
		expect(state.writeTokenRequired).toBe(true);
		expect(state.writeAccessGranted).toBe(false);
	});

	it('v1 欢迎帧不开启写权限入口', () => {
		const state = applyCollabFrame(createCollabStreamState(), welcomeFrame({ protocolVersion: 1 }));
		expect(state.protocolVersion).toBe(1);
		expect(state.writeTokenRequired).toBe(false);
	});

	it('追问帧按到达顺序缓存并按标识去重', () => {
		let state = createCollabStreamState();
		state = applyCollabFrame(state, followUpFrame('f1', 2));
		state = applyCollabFrame(state, followUpFrame('f2', 3));
		state = applyCollabFrame(state, followUpFrame('f1', 4));
		expect(state.followUps.map(item => item.followUpId)).toEqual(['f1', 'f2']);
	});
});
