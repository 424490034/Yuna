// info DebugDockPanel 组装单测：会话列表渲染与无会话空态（子控制器全部 mock）

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { messagesZhCN } from '../../../../../../../agent-chat/src/i18n/messages.zh-CN';
import type { IdeDapSessionSnapshot } from '../../../../../../../agent-chat/src/types/ipcTypes';
import { DebugDockPanel } from '../DebugDockPanel';

// info 可变会话快照（mock 工厂延迟读取，渲染前赋值）
let mockSessions: IdeDapSessionSnapshot[] = [];

jest.mock('../hooks/useDapSessions', () => ({
	useDapSessions: () => ({
		sessions: mockSessions,
		selectedSession: mockSessions[0] ?? null,
		selectSession: jest.fn(),
	}),
}));

jest.mock('../hooks/useDapInspect', () => ({
	useDapInspect: () => ({
		frames: [],
		frameId: null,
		selectFrame: jest.fn(),
		scopes: [],
		tree: null,
		stackLoading: false,
		inspectLoading: false,
		expandingReference: null,
		expandVariable: jest.fn(),
	}),
}));

jest.mock('../hooks/useDapActions', () => ({
	useDapActions: () => ({
		busyAction: null,
		outputText: '',
		evalResult: '',
		runFlow: jest.fn(),
		terminate: jest.fn(),
		evaluate: jest.fn(),
		fetchOutput: jest.fn(),
		clearOutput: jest.fn(),
		launch: jest.fn().mockResolvedValue(true),
		attach: jest.fn().mockResolvedValue(true),
	}),
}));

jest.mock('../hooks/useDapAdapters', () => ({
	useDapAdaptersList: () => ({ adapters: [], loading: false }),
}));

jest.mock('../hooks/useDapBreakpointsSync', () => ({
	useDapBreakpointsSync: () => ({ breakpoints: [], loading: false, refresh: jest.fn() }),
}));

jest.mock('../../../../../../../agent-chat/src/utils/debugStateStore', () => ({
	useLastDebugResult: () => null,
}));

/** 构造会话快照 */
function buildSession(overrides: Partial<IdeDapSessionSnapshot> = {}): IdeDapSessionSnapshot {
	return {
		id: 'sess-1',
		threadId: 't1',
		adapter: 'debugpy',
		program: '/w/main.py',
		state: 'stopped',
		status: 'stopped',
		cwd: '/w',
		launchedAt: '2026-01-01T00:00:00.000Z',
		lastUsedAt: '2026-01-01T00:00:00.000Z',
		capabilities: {},
		breakpointFiles: 0,
		breakpointCount: 0,
		functionBreakpointCount: 0,
		outputBytes: 0,
		outputTruncated: false,
		exitCode: null,
		needsConfigurationDone: false,
		...overrides,
	};
}

/** 渲染面板 */
function renderPanel() {
	return render(
		<I18nProvider>
			<DebugDockPanel threadId="t1" />
		</I18nProvider>,
	);
}

describe('DebugDockPanel', () => {
	beforeEach(() => {
		mockSessions = [];
	});

	it('渲染会话列表与工具栏', () => {
		mockSessions = [buildSession()];
		const { getByText, getByRole } = renderPanel();
		expect(getByText('main.py')).toBeTruthy();
		expect(getByText('stopped')).toBeTruthy();
		// info 文案取 zh-CN 词典真值；antd Button 会在两个汉字间自动插入空格，按角色 + 容错空白匹配
		const launchLabel = messagesZhCN['agent.debug.launch'];
		expect(getByRole('button', { name: new RegExp(launchLabel.split('').join('\\s*')) })).toBeTruthy();
	});

	it('无会话时展示空态', () => {
		const { getByText } = renderPanel();
		expect(getByText(messagesZhCN['agent.debug.noSession'])).toBeTruthy();
	});
});
