/** 会话列表状态徽标接线：真实消息终态经 listLight 透传为 turnStatus */
import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';

/** chatRpc 入参形状 */
type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 请求 */
function makeChatProps(action: string, args: unknown[], winId = 'win-main'): ChatProps {
	return {
		requestBody: { body: { action, args, yunaWinId: winId } },
	} as unknown as ChatProps;
}

/** 轻量列表响应形状 */
type LightResult = {
	threads: Array<{ id: string; turnStatus?: string }>;
};

const ROOT = 'D:/yuna-ai/thread-status';

/** 创建线程并写入真实消息（带终态标记） */
async function seedThread(messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; status?: 'failed' | 'aborted' }>): Promise<string> {
	const created = (await chatRpc(
		makeChatProps('threads:createScoped', [ROOT]),
	)) as unknown as { id: string };
	const snapshot = readSnapshot();
	snapshot.messages[created.id] = messages;
	writeSnapshot(snapshot);
	return created.id;
}

/** 拉取指定线程的列表行 */
async function readRow(threadId: string): Promise<{ id: string; turnStatus?: string } | undefined> {
	const list = (await chatRpc(
		makeChatProps('threads:listLightScoped', [ROOT]),
	)) as unknown as LightResult;
	return list.threads.find((row) => row.id === threadId);
}

describe('会话列表状态徽标接线', () => {
	beforeEach(() => {
		clearIdeChatStore();
	});

	it('失败末轮透传 error 状态', async () => {
		const threadId = await seedThread([
			{ id: 'u1', role: 'user', content: '执行' },
			{ id: 'a1', role: 'assistant', content: '失败', status: 'failed' },
		]);
		expect((await readRow(threadId))?.turnStatus).toBe('error');
	});

	it('中止末轮透传 aborted 状态', async () => {
		const threadId = await seedThread([
			{ id: 'u1', role: 'user', content: '执行' },
			{ id: 'a1', role: 'assistant', content: '已停止', status: 'aborted' },
		]);
		expect((await readRow(threadId))?.turnStatus).toBe('aborted');
	});

	it('正常末轮不写状态字段', async () => {
		const threadId = await seedThread([
			{ id: 'u1', role: 'user', content: '执行' },
			{ id: 'a1', role: 'assistant', content: '完成' },
		]);
		expect((await readRow(threadId))?.turnStatus).toBeUndefined();
	});
});
