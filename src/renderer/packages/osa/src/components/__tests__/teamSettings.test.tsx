import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TeamSettings } from '../TeamSettings';
import type { Chat } from '../../types';
import { api, refreshLists } from '../../store';

jest.mock('../../store', () => ({
	OSA_BASE: () => 'http://127.0.0.1:1',
	api: jest.fn(),
	refreshLists: jest.fn().mockResolvedValue(undefined),
}));

/** 被 mock 的 PATCH 接口 */
const apiMock = api as jest.Mock;
/** 被 mock 的列表刷新 */
const refreshMock = refreshLists as jest.Mock;

/** 构造群聊：默认未开启团队协作，可按用例覆盖 */
function makeChat(overrides: Partial<Chat> = {}): Chat {
	return {
		id: 7,
		kind: 'group',
		title: '团队验收群',
		bot_ids: [1, 2],
		pinned: 0,
		updated: 0,
		preview: '',
		lead: 1,
		image: null,
		team_enabled: false,
		team_workspace: '',
		team_approval_mode: 'ask',
		...overrides,
	};
}

/** nodeServer 成功响应（直接返回业务对象） */
function reply(data: unknown): Response {
	return {
		ok: true,
		status: 200,
		json: async () => data,
	} as Response;
}

describe('TeamSettings', () => {
	const originalFetch = (globalThis as unknown as { fetch?: unknown }).fetch;

	beforeEach(() => {
		apiMock.mockReset();
		refreshMock.mockClear();
	});

	afterEach(() => {
		(globalThis as unknown as { fetch?: unknown }).fetch = originalFetch;
	});

	it('点击团队协作复选框提交开启并采用服务端返回值', async () => {
		const chat = makeChat();
		apiMock.mockResolvedValueOnce({ ...chat, team_enabled: true });
		const onErr = jest.fn();
		render(<TeamSettings chat={chat} onErr={onErr} />);
		const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
		expect(checkbox.checked).toBe(false);

		fireEvent.click(checkbox);

		await waitFor(() => {
			expect(apiMock).toHaveBeenCalledWith('/osa/api/chats/7', {
				method: 'PATCH',
				body: { team_enabled: true },
			});
		});
		await waitFor(() => {
			expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
		});
		expect(refreshMock).toHaveBeenCalledTimes(1);
		expect(onErr).toHaveBeenCalledWith('');
	});

	it('通过文件夹选择器保存共享工作区，不再提供文本输入', async () => {
		const chat = makeChat({ team_enabled: true });
		const picked = 'D:\\team\\alpha';
		const fetchMock = jest.fn(async () => reply({ ok: true, path: picked }));
		(globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
		apiMock.mockResolvedValueOnce({ ...chat, team_workspace: picked });
		const onErr = jest.fn();
		render(<TeamSettings chat={chat} onErr={onErr} />);

		expect(screen.queryByRole('textbox')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: /选择文件夹|Choose folder/ }));

		await waitFor(() => {
			expect(fetchMock).toHaveBeenCalledTimes(1);
		});
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('http://127.0.0.1:1/api/ide/workspace/rpc');
		expect(JSON.parse(String(init.body))).toEqual({ action: 'workspace:pickDirectory', args: [] });
		await waitFor(() => {
			expect(apiMock).toHaveBeenCalledWith('/osa/api/chats/7', {
				method: 'PATCH',
				body: { team_workspace: picked },
			});
		});
		await waitFor(() => {
			expect(screen.getByTestId('team-workspace-path').textContent).toBe(picked);
		});
	});

	it('取消文件夹选择时不发送保存请求', async () => {
		const chat = makeChat({ team_enabled: true });
		(globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => reply({ ok: false, canceled: true }));
		const onErr = jest.fn();
		render(<TeamSettings chat={chat} onErr={onErr} />);

		const button = screen.getByRole('button', { name: /选择文件夹|Choose folder/ }) as HTMLButtonElement;
		fireEvent.click(button);

		await waitFor(() => {
			expect(button.disabled).toBe(false);
		});
		expect(apiMock).not.toHaveBeenCalled();
		expect(onErr).not.toHaveBeenCalledWith(expect.stringContaining('请求失败'));
	});

	it('清除共享工作区后回到默认提示文案', async () => {
		const chat = makeChat({ team_enabled: true, team_workspace: 'D:\\team\\alpha' });
		apiMock.mockResolvedValueOnce({ ...chat, team_workspace: '' });
		render(<TeamSettings chat={chat} onErr={jest.fn()} />);

		fireEvent.click(screen.getByRole('button', { name: /清除共享工作区|Clear shared workspace/ }));

		await waitFor(() => {
			expect(apiMock).toHaveBeenCalledWith('/osa/api/chats/7', {
				method: 'PATCH',
				body: { team_workspace: '' },
			});
		});
		await waitFor(() => {
			expect(screen.getByTestId('team-workspace-path').textContent).toMatch(/协调者当前工作区|coordinator's current workspace/);
		});
	});

	it('文件夹选择器打开期间重复点击只发起一次选择', async () => {
		const chat = makeChat({ team_enabled: true });
		let resolveFetch: ((value: Response) => void) | undefined;
		const fetchMock = jest.fn(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				}),
		);
		(globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
		render(<TeamSettings chat={chat} onErr={jest.fn()} />);

		const button = screen.getByRole('button', { name: /选择文件夹|Choose folder/ });
		fireEvent.click(button);
		fireEvent.click(button);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await waitFor(() => {
			expect((button as HTMLButtonElement).disabled).toBe(true);
		});
		resolveFetch?.(reply({ ok: false, canceled: true }));
		await waitFor(() => {
			expect((button as HTMLButtonElement).disabled).toBe(false);
		});
	});
});
