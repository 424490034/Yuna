/**
 * API 客户端单测：路径填充、查询参数、错误四分类、错误码映射
 */
import { SuperAgentError, callSuperAgent } from '../superAgentClient';

/** axios 实例桩（由 jest.mock 提供） */
const requestMock = jest.fn();

jest.mock('../harnessHttp', () => ({
	getHarnessHttp: () => ({
		request: (...args: unknown[]) => requestMock(...args),
	}),
}));

describe('Super-agent 客户端', () => {
	beforeEach(() => {
		requestMock.mockReset();
	});

	it('GET 路由拼出正确路径并透传查询参数', async () => {
		requestMock.mockResolvedValue({ data: { items: [], nextOffset: undefined } });

		await callSuperAgent('GET tickets', { query: { stage: 'person', limit: 20 } });

		expect(requestMock).toHaveBeenCalledWith({
			url: '/ai/superagent/tickets',
			method: 'GET',
			params: { stage: 'person', limit: 20 },
		});
	});

	it('路径参数按模板填充并编码', async () => {
		requestMock.mockResolvedValue({ data: {} });

		await callSuperAgent('GET tickets/:id', { params: { id: 'T 1/2' } });

		expect(requestMock).toHaveBeenCalledWith({
			url: '/ai/superagent/tickets/T%201%2F2',
			method: 'GET',
		});
	});

	it('POST 路由携带请求体', async () => {
		requestMock.mockResolvedValue({ data: { paused: true } });

		await callSuperAgent('POST executor/pause', { body: { paused: true } });

		expect(requestMock).toHaveBeenCalledWith({
			url: '/ai/superagent/executor/pause',
			method: 'POST',
			data: { paused: true },
		});
	});

	it('缺少路径参数时抛用户操作错误且不发请求', async () => {
		await expect(callSuperAgent('GET threads/:key', {})).rejects.toBeInstanceOf(SuperAgentError);
		expect(requestMock).not.toHaveBeenCalled();
	});

	it('无 response 归为 unreachable', async () => {
		requestMock.mockRejectedValue(new Error('connect ECONNREFUSED'));

		try {
			await callSuperAgent('GET state');
			throw new Error('应当抛错');
		} catch (err) {
			expect(err).toBeInstanceOf(SuperAgentError);
			expect((err as SuperAgentError).kind).toBe('unreachable');
		}
	});

	it('404 归为 missing', async () => {
		requestMock.mockRejectedValue({
			response: { status: 404, data: { message: 'Unknown ticket' } },
		});

		try {
			await callSuperAgent('GET tickets/:id', { params: { id: 'T-404' } });
			throw new Error('应当抛错');
		} catch (err) {
			const error = err as SuperAgentError;
			expect(error.kind).toBe('missing');
			expect(error.message).toBe('Unknown ticket');
		}
	});

	it('契约错误码决定分类（missing vs user）', async () => {
		requestMock.mockRejectedValueOnce({
			response: { status: 400, data: { code: 'unknownTicket', message: 'Unknown ticket' } },
		});
		try {
			await callSuperAgent('POST tickets/:id/retry', { params: { id: 'T-1' } });
		} catch (err) {
			expect((err as SuperAgentError).kind).toBe('missing');
			expect((err as SuperAgentError).code).toBe('unknownTicket');
		}

		requestMock.mockRejectedValueOnce({
			response: { status: 400, data: { code: 'ticketEnded', message: 'Ticket has ended' } },
		});
		try {
			await callSuperAgent('POST tickets/:id/retry', { params: { id: 'T-2' } });
		} catch (err) {
			expect((err as SuperAgentError).kind).toBe('user');
			expect((err as SuperAgentError).code).toBe('ticketEnded');
		}
	});

	it('5xx 归为 issues', async () => {
		requestMock.mockRejectedValue({
			response: { status: 503, data: { message: 'service unavailable' } },
		});

		try {
			await callSuperAgent('GET overview');
			throw new Error('应当抛错');
		} catch (err) {
			expect((err as SuperAgentError).kind).toBe('issues');
		}
	});

	it('timeout 选项透传给 axios 且默认不带（继承实例超时）', async () => {
		requestMock.mockResolvedValue({ data: {} });

		// info 显式超时：透传
		await callSuperAgent('GET state', { timeout: 8_000 });
		expect(requestMock).toHaveBeenLastCalledWith(
			expect.objectContaining({ timeout: 8_000 }),
		);

		// info 不传时不设置（axios 走实例默认 30s）
		await callSuperAgent('GET state');
		expect(requestMock).toHaveBeenLastCalledWith(
			expect.not.objectContaining({ timeout: expect.anything() }),
		);
	});
});
