/**
 * 压缩分隔线「查看压缩前」跳回 hook 测试（AC3 接线）：
 * 点击入口 → shell.invoke('thread:resumeFromSummary') 以分隔线消息 id 为锚；
 * 成功不重复打扰（回执经主进程结果消息进会话流，刷新由 done 事件既有链驱动）；
 * 失败必须回调可操作文案；请求期间登记 resumingId 防重复触发。
 */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { useCompactionDividerResume } from '../../../../../../agent-chat/src/hooks/useCompactionDividerResume';

/** 注入 i18n 上下文（hook 内产出失败提示文案） */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造注入的桌面壳 API（invoke 可编程） */
function buildShell(invoke: jest.Mock): NonNullable<Window['yunaShell']> {
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

type HookParams = Parameters<typeof useCompactionDividerResume>[0];

/** 渲染被测 hook（缺省线程 t1、成功回执） */
function renderResume(overrides: Partial<HookParams> = {}, invoke: jest.Mock = jest.fn(async () => ({ ok: true }))) {
	const onFeedback = jest.fn();
	const shell = buildShell(invoke);
	window.yunaShell = shell;
	const rendered = renderHook(
		() => useCompactionDividerResume({ threadId: 't1', onFeedback, ...overrides }),
		{ wrapper },
	);
	return { ...rendered, onFeedback, invoke };
}

afterEach(() => {
	delete (window as { yunaShell?: unknown }).yunaShell;
});

describe('useCompactionDividerResume', () => {
	it('跳回调用 thread:resumeFromSummary（线程 id + 分隔线消息 id 锚点）', async () => {
		const { result, invoke, onFeedback } = renderResume();
		await act(async () => {
			await result.current.resume('divider-msg');
		});
		expect(invoke).toHaveBeenCalledWith('thread:resumeFromSummary', {
			threadId: 't1',
			dividerEntryId: 'divider-msg',
		});
		// info 成功不打扰：回执已随主进程结果消息进会话流
		expect(onFeedback).not.toHaveBeenCalled();
	});

	it('请求期间登记 resumingId，结束后清空（入口按钮 loading 依据）', async () => {
		let release!: (value: unknown) => void;
		const invoke = jest.fn(
			() =>
				new Promise((resolve) => {
					release = resolve;
				}),
		);
		const { result } = renderResume({}, invoke);
		let pending!: Promise<void>;
		act(() => {
			pending = result.current.resume('divider-msg');
		});
		expect(result.current.resumingId).toBe('divider-msg');
		await act(async () => {
			release({ ok: true });
			await pending;
		});
		expect(result.current.resumingId).toBeNull();
	});

	it('在途重复触发被拒（防重复请求风暴）', async () => {
		let release!: (value: unknown) => void;
		const invoke = jest.fn(
			() =>
				new Promise((resolve) => {
					release = resolve;
				}),
		);
		const { result } = renderResume({}, invoke);
		let pending!: Promise<void>;
		act(() => {
			pending = result.current.resume('divider-msg');
		});
		await act(async () => {
			await result.current.resume('divider-msg-2');
		});
		expect(invoke).toHaveBeenCalledTimes(1);
		await act(async () => {
			release({ ok: true });
			await pending;
		});
	});

	it('RPC 回执失败 → 回调可操作失败文案（含原因）', async () => {
		const invoke = jest.fn(async () => ({ ok: false, error: 'chat-in-flight' }));
		const { result, onFeedback } = renderResume({}, invoke);
		await act(async () => {
			await result.current.resume('divider-msg');
		});
		expect(onFeedback).toHaveBeenCalledWith(false, expect.stringContaining('chat-in-flight'));
	});

	it('invoke 抛错 → 回调可操作失败文案（不外抛）', async () => {
		const invoke = jest.fn(async () => {
			throw new Error('network-down');
		});
		const { result, onFeedback } = renderResume({}, invoke);
		await act(async () => {
			await result.current.resume('divider-msg');
		});
		expect(onFeedback).toHaveBeenCalledWith(false, expect.any(String));
	});

	it('壳 API 缺失（非桌面环境）→ 回调可操作失败文案', async () => {
		const { result, onFeedback } = renderResume();
		delete (window as { yunaShell?: unknown }).yunaShell;
		await act(async () => {
			await result.current.resume('divider-msg');
		});
		expect(onFeedback).toHaveBeenCalledWith(false, expect.any(String));
	});

	it('线程 id 缺失时直接忽略（无锚点可跳回）', async () => {
		const { result, invoke } = renderResume({ threadId: null });
		await act(async () => {
			await result.current.resume('divider-msg');
		});
		expect(invoke).not.toHaveBeenCalled();
	});
});
