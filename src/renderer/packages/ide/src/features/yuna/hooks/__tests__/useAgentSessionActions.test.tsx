// info useAgentSessionActions 发送路径单测：发送成功不得清空当前详情导航作用域
import { act, renderHook } from '@testing-library/react';
import { useAgentSessionActions } from '../useAgentSessionActions';
import type { AgentSessionState } from '../useAgentSession';
import type { TFunction } from '../../i18n';

/** 发送成功的最小 shell 替身 */
const invoke = jest.fn(async () => ({ ok: true }));

/** 发送成功的最小会话状态（含当前分组作用域） */
const SESSION = {
	agentsById: {},
	selectedAgentId: 'a',
	selectionPinned: true,
	pendingUserInput: null,
	navScopeAgentIds: ['a', 'b'],
} as AgentSessionState;

describe('useAgentSessionActions 发送路径', () => {
	it('发送成功保留当前卡片分组作用域', async () => {
		const setSelectedAgent = jest.fn();
		const getAgentSession = jest.fn(() => SESSION);
		const { result } = renderHook(() =>
			useAgentSessionActions({
				shell: { invoke } as unknown as NonNullable<Window['yunaShell']>,
				currentId: 't1',
				currentIdRef: { current: 't1' },
				t: ((key: string) => key) as unknown as TFunction,
				agentRightSidebarOpen: true,
				agentRightSidebarView: 'agents',
				setSelectedAgent,
				getAgentSession,
				restoreAgentSession: jest.fn(),
				setAgentRightSidebarView: jest.fn(),
				setAgentRightSidebarOpen: jest.fn(),
				setCurrentId: jest.fn(),
				loadMessages: jest.fn(async () => undefined),
				onMessagesLoaded: jest.fn(),
				showTransientToast: jest.fn(),
			}),
		);

		await act(async () => {
			await expect(result.current.onSendAgentInput('a', 'hello', false)).resolves.toBe(true);
		});

		expect(setSelectedAgent).toHaveBeenCalledWith('t1', 'a', ['a', 'b']);
	});
});
