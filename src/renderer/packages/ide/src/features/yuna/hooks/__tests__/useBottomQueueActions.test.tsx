/**
 * 队列操作「必有反馈」回归：
 * 终止并发送 / 删除 / 排序 / 暂停 失败时必须回调可见反馈，禁止「点了没反应」；
 * 成功路径不得打扰用户（不触发反馈）。
 */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import type { IdeChatQueueItem } from '../../../../../../agent-chat/src/types/queueTypes';
import { useBottomQueueActions } from '../../../../../../agent-chat/src/hooks/useBottomQueueActions';

/** 注入 i18n 上下文（hook 内使用 useI18n 产出提示文案） */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造可编程的队列操作集合，默认全部成功 */
function buildOps(overrides: Record<string, unknown> = {}) {
	return {
		take: jest.fn(async () => null),
		remove: jest.fn(async () => true),
		reorder: jest.fn(async () => true),
		pause: jest.fn(async () => true),
		resume: jest.fn(async () => true),
		terminateAndSendHead: jest.fn(async () => ({ ok: true })),
		...overrides,
	} as unknown as Parameters<typeof useBottomQueueActions>[0]['ops'];
}

/** 渲染被测 hook（refs 用可变对象模拟） */
function renderActions(
	ops: ReturnType<typeof buildOps>,
	paused = false,
	onFeedback = jest.fn(),
) {
	return renderHook(
		() =>
			useBottomQueueActions({
				ops,
				paused,
				threadIdRef: { current: 't1' } as never,
				composerSegmentsRef: { current: [] } as never,
				setComposerSegments: jest.fn(),
				onFeedback,
			}),
		{ wrapper },
	);
}

const queueItem = { id: 'q1' } as IdeChatQueueItem;

describe('队列操作失败必须有可见反馈', () => {
	it('终止并发送被持久阻塞（blocked）→ 提示「无法终止并发送」', async () => {
		const ops = buildOps({
			terminateAndSendHead: jest.fn(async () => ({ ok: false, error: 'blocked' })),
		});
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onTerminateAndSend();
		});

		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('无法终止并发送'));
	});

	it('终止并发送通道异常（非 blocked）→ 提示通用失败', async () => {
		const ops = buildOps({
			terminateAndSendHead: jest.fn(async () => ({ ok: false })),
		});
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onTerminateAndSend();
		});

		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('队列操作未生效'));
	});

	it('终止并发送成功 → 不打扰用户', async () => {
		const ops = buildOps();
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onTerminateAndSend();
		});

		expect(onFeedback).not.toHaveBeenCalled();
	});

	it('删除失败 → 可见反馈', async () => {
		const ops = buildOps({ remove: jest.fn(async () => false) });
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onRemove(queueItem);
		});

		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('队列操作未生效'));
	});

	it('排序失败 → 可见反馈', async () => {
		const ops = buildOps({ reorder: jest.fn(async () => false) });
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onReorder(['q2', 'q1']);
		});

		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('队列操作未生效'));
	});

	it('暂停失败 → 可见反馈', async () => {
		const ops = buildOps({ pause: jest.fn(async () => false) });
		const onFeedback = jest.fn();
		const { result } = renderActions(ops, false, onFeedback);

		await act(async () => {
			await result.current.onTogglePause();
		});

		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('队列操作未生效'));
	});

	it('操作进行中 busyKey 被置位并在结束后清除（用户可感知正在执行）', async () => {
		let release: (() => void) | null = null;
		const ops = buildOps({
			terminateAndSendHead: jest.fn(
				() =>
					new Promise<{ ok: boolean }>((resolve) => {
						release = () => resolve({ ok: true });
					}),
			),
		});
		const { result } = renderActions(ops);

		let pending: Promise<void>;
		act(() => {
			pending = result.current.onTerminateAndSend();
		});
		expect(result.current.busyKey).toBe('terminate');

		await act(async () => {
			release?.();
			await pending!;
		});
		expect(result.current.busyKey).toBeNull();
	});
});
