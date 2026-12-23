/**
 * guest 写令牌 hook：提交调用、loading 节流、成功后清空与安全错误文案。
 */
import { act, renderHook } from '@testing-library/react';
import type { CollabRpcBody, CollabRpcResponse } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { useCollabWriteToken, type CollabWriteTokenMessages } from '../../../../../../../../agent-chat/src/components/settings/collab/useCollabWriteToken';

/** 测试安全文案 */
const messages: CollabWriteTokenMessages = {
	required: '请先输入写令牌',
	failed: '写令牌提交失败，请确认令牌后重试',
	unreachable: '写令牌提交失败，服务暂不可达',
};

/** 解析挂起的发送调用 */
function deferredSend(): {
	send: (body: CollabRpcBody) => Promise<CollabRpcResponse>;
	resolve: (response: CollabRpcResponse) => void;
	body: () => CollabRpcBody | null;
} {
	let resolve: (response: CollabRpcResponse) => void = () => undefined;
	let captured: CollabRpcBody | null = null;
	const send = (body: CollabRpcBody): Promise<CollabRpcResponse> => {
		captured = body;
		return new Promise<CollabRpcResponse>((done) => {
			resolve = done;
		});
	};
	return { send, resolve: (response) => resolve(response), body: () => captured };
}

describe('useCollabWriteToken', () => {
	it('提交期间 loading 且成功后清空输入并标记等待校验', async () => {
		const pending = deferredSend();
		const { result } = renderHook(() =>
			useCollabWriteToken({ connectionToken: 'conn-1', send: pending.send, messages }),
		);

		act(() => result.current.setToken('write-secret'));
		let submitPromise: Promise<void> = Promise.resolve();
		act(() => {
			submitPromise = result.current.submit();
		});
		expect(result.current.loading).toBe(true);
		expect(pending.body()).toEqual({
			action: 'write-token',
			connectionToken: 'conn-1',
			writeToken: 'write-secret',
		});

		await act(async () => {
			pending.resolve({ ok: true });
			await submitPromise;
		});
		expect(result.current.loading).toBe(false);
		expect(result.current.token).toBe('');
		expect(result.current.submitted).toBe(true);
		expect(result.current.error).toBeNull();
	});

	it('失败只展示安全文案且保留输入便于重试', async () => {
		const send = jest.fn(
			async (): Promise<CollabRpcResponse> => ({
				ok: false,
				code: 'forbidden',
				error: '写令牌校验失败',
			}),
		);
		const { result } = renderHook(() =>
			useCollabWriteToken({ connectionToken: 'conn-1', send, messages }),
		);

		act(() => result.current.setToken('wrong-secret'));
		await act(async () => {
			await result.current.submit();
		});
		expect(result.current.error).toBe(messages.failed);
		expect(result.current.error).not.toContain('wrong-secret');
		expect(result.current.token).toBe('wrong-secret');
		expect(result.current.submitted).toBe(false);
	});

	it('空输入不发起请求', async () => {
		const send = jest.fn(async (): Promise<CollabRpcResponse> => ({ ok: true }));
		const { result } = renderHook(() =>
			useCollabWriteToken({ connectionToken: 'conn-1', send, messages }),
		);

		await act(async () => {
			await result.current.submit();
		});
		expect(send).not.toHaveBeenCalled();
		expect(result.current.error).toBe(messages.required);
	});
});
