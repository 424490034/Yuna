// info useAgentSessionActions 发送路径单测：发送成功不得清空当前详情导航作用域
import { act, renderHook } from '@testing-library/react';
import { useAgentSessionActions } from '../useAgentSessionActions';
import type { AgentSessionState } from '../../../../../../agent-chat/src/hooks/useAgentSession';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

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

	it('提交用户输入应答失败时返回 false 并保留可答状态', async () => {
		const failInvoke = jest.fn(async () => ({ ok: false, error: '提交失败' }));
		const showTransientToast = jest.fn();
		const { result } = renderHook(() =>
			useAgentSessionActions({
				shell: { invoke: failInvoke } as unknown as NonNullable<Window['yunaShell']>,
				currentId: 't1',
				currentIdRef: { current: 't1' },
				t: ((key: string) => key) as unknown as TFunction,
				agentRightSidebarOpen: true,
				agentRightSidebarView: 'agents',
				setSelectedAgent: jest.fn(),
				getAgentSession: jest.fn(),
				restoreAgentSession: jest.fn(),
				setAgentRightSidebarView: jest.fn(),
				setAgentRightSidebarOpen: jest.fn(),
				setCurrentId: jest.fn(),
				loadMessages: jest.fn(async () => undefined),
				onMessagesLoaded: jest.fn(),
				showTransientToast,
			}),
		);

		await act(async () => {
			await expect(
				result.current.onSubmitAgentUserInput('req-1', { data: {} }),
			).resolves.toBe(false);
		});

		expect(failInvoke).toHaveBeenCalledWith('agent:userInputRespond', {
			requestId: 'req-1',
			data: {},
		});
		expect(showTransientToast).toHaveBeenCalledWith(false, '提交失败');
	});

	it('提交用户输入应答成功时返回 true 并提示已提交', async () => {
		const okInvoke = jest.fn(async () => ({ ok: true }));
		const showTransientToast = jest.fn();
		const { result } = renderHook(() =>
			useAgentSessionActions({
				shell: { invoke: okInvoke } as unknown as NonNullable<Window['yunaShell']>,
				currentId: 't1',
				currentIdRef: { current: 't1' },
				t: ((key: string) => key) as unknown as TFunction,
				agentRightSidebarOpen: false,
				agentRightSidebarView: 'agents',
				setSelectedAgent: jest.fn(),
				getAgentSession: jest.fn(),
				restoreAgentSession: jest.fn(),
				setAgentRightSidebarView: jest.fn(),
				setAgentRightSidebarOpen: jest.fn(),
				setCurrentId: jest.fn(),
				loadMessages: jest.fn(async () => undefined),
				onMessagesLoaded: jest.fn(),
				showTransientToast,
			}),
		);

		await act(async () => {
			await expect(
				result.current.onSubmitAgentUserInput('req-2', { data: { answer: '允许' } }),
			).resolves.toBe(true);
		});

		expect(okInvoke).toHaveBeenCalledWith('agent:userInputRespond', {
			requestId: 'req-2',
			data: { answer: '允许' },
		});
		expect(showTransientToast).toHaveBeenCalledWith(true, 'agent.userInput.submittedToast');
	});
});
