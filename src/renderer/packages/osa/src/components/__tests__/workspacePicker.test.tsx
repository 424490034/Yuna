import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WorkspacePicker from '../WorkspacePicker';

jest.mock('../../store', () => ({
	OSA_BASE: () => 'http://127.0.0.1:1',
}));

type NodeRpcBody = { action: string; args: unknown[] };
type FetchReply = { ok: boolean; data: unknown };

/** 构造 nodeServer 成功响应（workspace RPC 直接返回 { ok, ... }，没有 success/data 信封） */
function reply(data: unknown): Response {
	return {
		ok: true,
		status: 200,
		json: async () => data,
	} as Response;
}

/** 安装工作区 RPC 与最近列表的 fetch mock */
function mockFetch(pickResults: FetchReply[]) {
	const calls: { url: string; body: NodeRpcBody }[] = [];
	let pickIndex = 0;
	const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body ?? '{}')) as NodeRpcBody;
		calls.push({ url, body });
		if (body.action === 'workspace:listRecents') {
			return reply({ paths: ['/recent/a'], recents: [] });
		}
		if (body.action === 'workspace:pickDirectory') {
			const next = pickResults[pickIndex] ?? { ok: false, data: { ok: false, canceled: true } };
			pickIndex += 1;
			return reply(next.data);
		}
		return reply({});
	});
	(globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
	return { calls, fetchMock };
}

describe('WorkspacePicker', () => {
	it('通过文件夹选择器连续选择文件夹，每选一次追加一个工作区', async () => {
		const { calls } = mockFetch([
			{ ok: true, data: { ok: true, path: 'D:\\proj\\alpha' } },
			{ ok: true, data: { ok: true, path: '/home/user/beta' } },
		]);
		const onChange = jest.fn();
		const { rerender } = render(<WorkspacePicker value={[]} onChange={onChange} />);
		const button = await screen.findByRole('button', { name: /选择文件夹|Choose folder/ });
		expect(screen.queryByPlaceholderText(/输入工作区/)).toBeNull();

		fireEvent.click(button);
		await waitFor(() => {
			expect(onChange).toHaveBeenCalledWith([{ path: 'D:\\proj\\alpha', name: 'alpha' }]);
		});

		const first = (onChange.mock.calls[0] as [{ path: string; name: string }[]])[0];
		rerender(<WorkspacePicker value={first} onChange={onChange} />);
		fireEvent.click(screen.getByRole('button', { name: /选择文件夹|Choose folder/ }));
		await waitFor(() => {
			expect(onChange).toHaveBeenLastCalledWith([
				{ path: 'D:\\proj\\alpha', name: 'alpha' },
				{ path: '/home/user/beta', name: 'beta' },
			]);
		});
		expect(calls.filter((c) => c.body.action === 'workspace:pickDirectory')).toHaveLength(2);
		expect(calls.find((c) => c.body.action === 'workspace:listRecents')?.url).toBe('http://127.0.0.1:1/api/ide/workspace/rpc');
	});

	it('重复选择已绑定文件夹时提示错误且不重复追加', async () => {
		mockFetch([{ ok: true, data: { ok: true, path: 'D:\\proj\\alpha' } }]);
		const onChange = jest.fn();
		render(<WorkspacePicker value={[{ path: 'd:/proj/alpha', name: 'alpha' }]} onChange={onChange} />);
		const button = await screen.findByRole('button', { name: /选择文件夹|Choose folder/ });
		fireEvent.click(button);
		expect(await screen.findByText(/这个工作区已经在列表里了|This workspace is already in the list/)).toBeTruthy();
		expect(onChange).not.toHaveBeenCalled();
	});

	it('取消选择时不追加工作区', async () => {
		mockFetch([{ ok: true, data: { ok: false, canceled: true } }]);
		const onChange = jest.fn();
		render(<WorkspacePicker value={[]} onChange={onChange} />);
		const button = await screen.findByRole('button', { name: /选择文件夹|Choose folder/ });
		fireEvent.click(button);
		await waitFor(() => {
			expect((button as HTMLButtonElement).disabled).toBe(false);
		});
		expect(onChange).not.toHaveBeenCalled();
	});
});
