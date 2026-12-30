import { IdeRpcError, postIde, unwrapIdeRpc } from '../ideRpc';

jest.mock('../store', () => ({
	OSA_BASE: () => 'http://127.0.0.1:1',
}));

jest.mock('../i18n', () => ({
	t: (text: string) => text,
}));

/** 构造一次 fetch 的成功响应 */
function reply(status: number, body: unknown): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
	} as Response;
}

describe('ideRpc', () => {
	const originalFetch = (globalThis as unknown as { fetch?: unknown }).fetch;

	afterEach(() => {
		(globalThis as unknown as { fetch?: unknown }).fetch = originalFetch;
	});

	it('解包 {success,data} 与直接业务对象两种成功形状', () => {
		expect(unwrapIdeRpc<{ value: number }>({ success: true, data: { value: 1 } })).toEqual({ value: 1 });
		expect(unwrapIdeRpc<{ ok: true; value: number }>({ ok: true, value: 2 })).toEqual({ ok: true, value: 2 });
	});

	it('ok:false 转成带业务码的错误，而不是返回一个“成功”对象', () => {
		expect(() => unwrapIdeRpc({ ok: false, error: 'account-not-found' })).toThrow(IdeRpcError);
		try {
			unwrapIdeRpc({ ok: false, error: 'account-not-found' });
		} catch (error) {
			expect(error).toBeInstanceOf(IdeRpcError);
			expect((error as IdeRpcError).code).toBe('account-not-found');
		}
	});

	it('用户取消选择（ok:false + canceled:true）不当作错误抛出', () => {
		expect(unwrapIdeRpc({ ok: false, canceled: true })).toEqual({ ok: false, canceled: true });
	});

	it('HTTP 200 且 success:false 时抛出服务端给出的错误文本', async () => {
		(globalThis as unknown as { fetch: unknown }).fetch = jest
			.fn()
			.mockResolvedValueOnce(reply(200, { success: false, error: '搜索服务未配置' }));
		await expect(postIde('/api/demo', {})).rejects.toThrow('搜索服务未配置');
	});

	it('直接向 nodeServer 的 /api 路径发 POST 并返回解包数据', async () => {
		const fetchMock = jest
			.fn()
			.mockResolvedValueOnce(reply(200, { ok: true, paths: ['D:\\proj'] }));
		(globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
		const result = await postIde<{ paths: string[] }>('/api/ide/workspace/rpc', {
			action: 'workspace:listRecents',
			args: [],
		});
		expect(result.paths).toEqual(['D:\\proj']);
		expect(fetchMock).toHaveBeenCalledWith(
			'http://127.0.0.1:1/api/ide/workspace/rpc',
			expect.objectContaining({ method: 'POST' }),
		);
	});

	it('非 2xx 响应使用 message 作为错误信息', async () => {
		(globalThis as unknown as { fetch: unknown }).fetch = jest
			.fn()
			.mockResolvedValueOnce(reply(500, { message: '路由失败' }));
		await expect(postIde('/api/demo', {})).rejects.toThrow('路由失败');
	});
});
