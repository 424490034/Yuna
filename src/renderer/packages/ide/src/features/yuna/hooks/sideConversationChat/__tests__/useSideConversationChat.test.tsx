/**
 * useSideConversationChat 测试
 * 覆盖：挂载加载消息、send 载荷与乐观追加、流式 delta 隔离（写 side store 而非全局 streamingStore）、
 * 他线程事件不串流、done 后 loadMessages 刷新、stop 中止、非激活暂停订阅
 */

import { act, renderHook, waitFor } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/utils/streamingStore', () => {
	const actual = jest.requireActual('../../../../../../../agent-chat/src/utils/streamingStore');
	return { ...actual, streamingStore: { ...actual.streamingStore } };
});

import { streamingStore } from '../../../../../../../agent-chat/src/utils/streamingStore';
import { useSideConversationChat } from '../useSideConversationChat';
import type { ChatMessage } from '../../../../../../../agent-chat/src/types/threadTypes';

/** 收集 subscribeChat 回调（测试派发流式事件用） */
const chatListeners = new Set<(raw: unknown) => void>();

/** 等待一帧：触发 side store 的 rAF 合帧发布 */
const nextFrame = (): Promise<void> =>
	new Promise<void>((resolve) => {
		requestAnimationFrame(() => resolve());
	});

/** 构造假 shell（invoke + subscribeChat） */
const makeShell = () => {
	const invoke = jest.fn();
	const shell = {
		invoke,
		subscribeChat: (cb: (raw: unknown) => void) => {
			chatListeners.add(cb);
			return () => {
				chatListeners.delete(cb);
			};
		},
	} as unknown as Window['yunaShell'];
	return { shell, invoke };
};

/** 派发一条流式事件 */
const emit = (payload: unknown): void => {
	for (const cb of chatListeners) {
		cb(payload);
	}
};

/** hook 依赖（i18n/模型条目测试桩） */
const deps = {
	t: (key: string) => key,
	defaultModel: 'model-a',
	modelEntries: [],
};

/** 等待挂载加载完成 */
async function waitForLoaded(invoke: jest.Mock, threadId: string): Promise<void> {
	await waitFor(() => {
		expect(invoke).toHaveBeenCalledWith('threads:messages', threadId);
	});
}

beforeEach(() => {
	chatListeners.clear();
});

describe('useSideConversationChat', () => {
	it('挂载即加载指定线程消息', async () => {
		const { shell, invoke } = makeShell();
		const msgs: ChatMessage[] = [
			{ role: 'user', content: '你好' },
			{ role: 'assistant', content: '在的' },
		] as unknown as ChatMessage[];
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: msgs };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');
		await waitFor(() => {
			expect(result.current.messages).toEqual(msgs);
		});
	});

	it('send 携带正确线程/模式/模型载荷并乐观追加用户消息', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题', { segments: undefined });
		});
		const sendCall = invoke.mock.calls.find(([action]) => action === 'chat:send');
		expect(sendCall).toBeDefined();
		const payload = sendCall![1] as Record<string, unknown>;
		expect(payload.threadId).toBe('t1');
		expect(payload.text).toBe('问题');
		expect(payload.mode).toBe('agent');
		expect(payload.modelId).toBe('model-a');
		expect(typeof payload.streamNonce).toBe('number');
		expect(result.current.messages).toHaveLength(1);
		expect(result.current.messages[0].content).toBe('问题');
	});

	it('流式 delta 写入 side store，不触碰全局 streamingStore', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题');
		});
		const nonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;

		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '你好', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('你好');
		// info 隔离断言：全局 store 未被 side 流写入
		expect(streamingStore.getStreaming()).toBe('');
	});

	it('他线程 delta 不影响本 hook 的 side store', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			emit({ type: 'delta', threadId: 'other', text: '别的话', streamNonce: 1 });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('');
	});

	it('非激活时暂停订阅：流式更新不触发重渲染，切回激活后恢复最新快照', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result, rerender } = renderHook(
			({ active }: { active: boolean }) =>
				useSideConversationChat({ shell, threadId: 't1', deps, active }),
			{ initialProps: { active: true } },
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题');
		});
		const nonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;

		// 切非激活：后续 delta 只累积到 store，不通知订阅
		await act(async () => {
			rerender({ active: false });
		});
		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '离线累积', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('');

		// 切回激活：flushNow 立即发布累积正文
		await act(async () => {
			rerender({ active: true });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('离线累积');
	});

	it('done 后清空 side store 并经 loadMessages 刷新消息', async () => {
		const { shell, invoke } = makeShell();
		const msgs: ChatMessage[] = [
			{ role: 'user', content: '问题' },
			{ role: 'assistant', content: '回答' },
		] as unknown as ChatMessage[];
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: msgs };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题');
		});
		const nonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;
		const before = invoke.mock.calls.filter(([action]) => action === 'threads:messages').length;

		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '回', streamNonce: nonce });
			emit({ type: 'done', threadId: 't1', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('');
		await waitFor(() => {
			expect(
				invoke.mock.calls.filter(([action]) => action === 'threads:messages').length,
			).toBeGreaterThan(before);
		});
		expect(result.current.messages).toEqual(msgs);
	});

	it('空闲收到 side_context 只刷新消息，不进入回复态且仍可发送', async () => {
		const { shell, invoke } = makeShell();
		const before = [
			{ role: 'user', content: '原文摘要', meta: { sideContext: true } },
		] as unknown as ChatMessage[];
		const after = [
			{ role: 'user', content: '压缩后的摘要', meta: { sideContext: true } },
		] as unknown as ChatMessage[];
		let readCount = 0;
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				readCount += 1;
				return { ok: true, messages: readCount === 1 ? before : after };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');
		await waitFor(() => {
			expect(result.current.messages).toEqual(before);
		});

		await act(async () => {
			emit({ type: 'side_context', threadId: 't1', ready: true });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
		await waitFor(() => {
			expect(result.current.messages).toEqual(after);
		});

		// info 摘要后台完成不应留下等待锁，用户必须可以立即发起第一轮
		await act(async () => {
			await result.current.send('现在可以提问');
		});
		expect(invoke.mock.calls.some(([action]) => action === 'chat:send')).toBe(true);
	});

	it.each([
		['thread_title_updated', { title: '自动命名' }],
		[
			'context_usage',
			{
				modelId: 'model-a',
				usedTokens: 10,
				preCompactTokens: 20,
				thresholdTokens: 30,
				windowTokens: 40,
				level: 'none',
			},
		],
		[
			'request_trace',
			{
				trace: {
					id: 1,
					provider: 'p',
					model: 'm',
					startedAt: 1,
					attempt: 1,
					retries: [],
					frames: 0,
					pings: 0,
					chars: 0,
					longestGapMs: 0,
				},
			},
		],
		['auto_retry', { status: 'retrying', attempt: 1, maxAttempts: 3, delayMs: 1000 }],
	])('空闲收到控制事件 %s 不进入回复态', async (type, payload) => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			emit({ type, threadId: 't1', ...payload });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
	});

	it('空闲控制事件不会抢占等待态与 nonce，后续真实流仍可进入并收敛', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			emit({
				type: 'context_overflow_recovered',
				threadId: 't1',
				attempt: 1,
				streamNonce: 99,
			});
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);

		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '真实流输出', streamNonce: 42 });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(true);
		expect(result.current.liveStream.text).toBe('真实流输出');

		await act(async () => {
			emit({ type: 'done', threadId: 't1', text: '', streamNonce: 42 });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
	});

	it('流式回复中收到 side_context 不打断本轮，后续 delta 与 done 正常收敛', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题');
		});
		const nonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;

		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '第一段', streamNonce: nonce });
			emit({ type: 'side_context', threadId: 't1', ready: true });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(true);
		expect(result.current.liveStream.text).toBe('第一段');

		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '第二段', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('第一段第二段');

		await act(async () => {
			emit({ type: 'done', threadId: 't1', text: '', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
		expect(result.current.liveStream.text).toBe('');
	});

	it('非激活挂载后切回激活恢复每帧发布（档位不滞留低档）', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result, rerender } = renderHook(
			({ active }: { active: boolean }) =>
				useSideConversationChat({ shell, threadId: 't1', deps, active }),
			{ initialProps: { active: false } },
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('问题');
		});
		const nonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;

		// 非激活期间累积正文（无订阅者直写快照，不通知渲染）
		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '离线累积', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('');

		// 切回激活：flushNow 立即发布（绕过低档间隔）
		// info 该断言在 lastPublishAt=0 时即使还原低档门控也会通过，主要防护来自
		// info sideLiveStreamStore 的 store 层用例与下方「新 delta 首帧即发布」断言
		await act(async () => {
			rerender({ active: true });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('离线累积');

		// 激活后新 delta 首帧即发布（档位已回切高档，不被 250ms 低档压制）
		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '再', streamNonce: nonce });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('离线累积再');
	});

	it('stop 调用 chat:abort 中止当前线程', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.stop();
		});
		const abortCall = invoke.mock.calls.find(([action]) => action === 'chat:abort');
		expect(abortCall).toBeDefined();
		expect(abortCall![1]).toBe('t1');
	});

	it('continueTurn 调用 chat:continue 并携带递增 nonce', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			await result.current.send('第一问');
		});
		const firstNonce = (invoke.mock.calls.find(([action]) => action === 'chat:send')![1] as {
			streamNonce: number;
		}).streamNonce;
		// info send 回合先收敛（awaiting 复位）再续跑
		await act(async () => {
			emit({ type: 'done', threadId: 't1', streamNonce: firstNonce });
			await nextFrame();
		});
		await act(async () => {
			await result.current.continueTurn();
		});
		const continueCall = invoke.mock.calls.find(([action]) => action === 'chat:continue');
		expect(continueCall).toBeDefined();
		expect((continueCall![1] as { threadId: string }).threadId).toBe('t1');
		expect((continueCall![1] as { streamNonce: number }).streamNonce).toBe(firstNonce + 1);
		expect(result.current.isStreaming).toBe(true);
	});

	it('外部轮（未登记 nonce）自动进入等待态并采纳其序列，done 后收敛', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		// info 外部轮事件：本 hook 未发起 send，delta 到达应置 isStreaming 并采纳 nonce
		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '外部轮输出', streamNonce: 7 });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(true);
		expect(result.current.liveStream.text).toBe('外部轮输出');
		// info 后续同序列事件正常消费
		await act(async () => {
			emit({ type: 'delta', threadId: 't1', text: '续', streamNonce: 7 });
			await nextFrame();
		});
		expect(result.current.liveStream.text).toBe('外部轮输出续');
		// info done 收敛：等待态复位、消息刷新
		await act(async () => {
			emit({ type: 'done', threadId: 't1', streamNonce: 7 });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
	});

	it.each([
		['thinking_delta', { text: '思考' }],
		['tool_input_delta', { name: 'read', partialJson: '{"path":"a"}', index: 0 }],
		['tool_call', { name: 'read', args: '{"path":"a"}', toolCallId: 'call-1' }],
		['tool_result', { name: 'read', result: 'ok', success: true, toolCallId: 'call-1' }],
		['tool_progress', { name: 'read', phase: 'running', detail: '读取中' }],
	])('外部轮首个 %s 事件仍自动进入等待态', async (type, payload) => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const { result } = renderHook(() =>
			useSideConversationChat({ shell, threadId: 't1', deps }),
		);
		await waitForLoaded(invoke, 't1');

		await act(async () => {
			emit({ type, threadId: 't1', streamNonce: 7, ...payload });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(true);

		await act(async () => {
			emit({ type: 'done', threadId: 't1', text: '', streamNonce: 7 });
			await nextFrame();
		});
		expect(result.current.isStreaming).toBe(false);
	});

	it('两个 Tab 并行流式互不串流', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (action: string) => {
			if (action === 'threads:messages') {
				return { ok: true, messages: [] };
			}
			return { ok: true };
		});
		const a = renderHook(() => useSideConversationChat({ shell, threadId: 'ta', deps }));
		const b = renderHook(() => useSideConversationChat({ shell, threadId: 'tb', deps }));
		await waitForLoaded(invoke, 'ta');
		await waitForLoaded(invoke, 'tb');

		await act(async () => {
			await a.result.current.send('问题A');
		});
		await act(async () => {
			await b.result.current.send('问题B');
		});
		const nonceA = (invoke.mock.calls.filter(([action]) => action === 'chat:send')[0]![1] as {
			streamNonce: number;
		}).streamNonce;
		const nonceB = (invoke.mock.calls.filter(([action]) => action === 'chat:send')[1]![1] as {
			streamNonce: number;
		}).streamNonce;

		await act(async () => {
			emit({ type: 'delta', threadId: 'ta', text: '答A', streamNonce: nonceA });
			emit({ type: 'delta', threadId: 'tb', text: '答B', streamNonce: nonceB });
			emit({ type: 'delta', threadId: 'ta', text: '续', streamNonce: nonceA });
			await nextFrame();
		});
		expect(a.result.current.liveStream.text).toBe('答A续');
		expect(b.result.current.liveStream.text).toBe('答B');
	});
});
