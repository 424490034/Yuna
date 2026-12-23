/**
 * 源代码管理设置区测试：控件渲染、开关/下拉/恢复默认交互与偏好动作调用。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { useScmViewPrefs, type ScmViewPrefsState } from '../../../../../../../agent-chat/src/hooks/useScmViewPrefs';
import { ScmSettingsSection } from '../../../../../../../agent-chat/src/components/settings/ScmSettingsSection';

jest.mock('../../../../../../../agent-chat/src/hooks/useScmViewPrefs', () => ({
	useScmViewPrefs: jest.fn(),
}));

// info 恢复默认走统一确认框：mock 为直接执行 onOk，保持原「点击即重置」断言
jest.mock('../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells', () => {
	const actual = jest.requireActual('../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells');
	return {
		...actual,
		settingsOverlayConfirm: jest.fn((options: { onOk?: () => void | Promise<void> }) => {
			options.onOk?.();
		}),
	};
});

/** 偏好 hook mock */
const useScmViewPrefsMock = useScmViewPrefs as jest.MockedFunction<typeof useScmViewPrefs>;

/** 默认偏好状态 */
const baseState: ScmViewPrefsState = {
	viewMode: 'tree',
	sortKey: 'path',
	historyViewMode: 'tree',
	alwaysShowActions: false,
	autoReveal: true,
	untrackedChanges: 'mixed',
	alwaysShowStagedChangesGroup: false,
	openDiffOnClick: true,
	showActionButton: true,
	showInputActionButton: true,
	inputMinLineCount: 1,
	inputMaxLineCount: 10,
	inputFontSize: 13,
	compactFolders: true,
	alwaysShowRepositories: false,
	enableSmartCommit: false,
	suggestSmartCommit: true,
	postCommitCommand: 'none',
	alwaysSignOff: false,
	allowNoVerifyCommit: false,
	confirmDiscard: true,
	confirmEmptyCommits: true,
	hiddenRepos: [],
	graphRefFilter: '',
	graphShowIncoming: true,
	graphShowOutgoing: true,
};

/** 构造偏好 hook 返回值（覆盖状态并按需替换动作） */
function createPrefs(overrides: Partial<ScmViewPrefsState> = {}) {
	return {
		...baseState,
		...overrides,
		setViewMode: jest.fn(),
		setSortKey: jest.fn(),
		setHistoryViewMode: jest.fn(),
		setAlwaysShowActions: jest.fn(),
		setAutoReveal: jest.fn(),
		setUntrackedChanges: jest.fn(),
		setAlwaysShowStagedChangesGroup: jest.fn(),
		setOpenDiffOnClick: jest.fn(),
		setShowActionButton: jest.fn(),
		setShowInputActionButton: jest.fn(),
		setInputMinLineCount: jest.fn(),
		setInputMaxLineCount: jest.fn(),
		setInputFontSize: jest.fn(),
		setCompactFolders: jest.fn(),
		setAlwaysShowRepositories: jest.fn(),
		setEnableSmartCommit: jest.fn(),
		setSuggestSmartCommit: jest.fn(),
		setPostCommitCommand: jest.fn(),
		setAlwaysSignOff: jest.fn(),
		setAllowNoVerifyCommit: jest.fn(),
		setConfirmDiscard: jest.fn(),
		setConfirmEmptyCommits: jest.fn(),
		toggleRepoVisibility: jest.fn(),
		setGraphRefFilter: jest.fn(),
		setGraphShowIncoming: jest.fn(),
		setGraphShowOutgoing: jest.fn(),
		reset: jest.fn(),
	};
}

/** 渲染设置区 */
function renderSection(prefs: ReturnType<typeof createPrefs>) {
	useScmViewPrefsMock.mockReturnValue(prefs);
	return render(
		<I18nProvider>
			<ScmSettingsSection />
		</I18nProvider>,
	);
}

describe('ScmSettingsSection（源代码管理设置区）', () => {
	it('渲染标题与三组设置卡片', () => {
		renderSection(createPrefs());
		expect(screen.getByText('源代码管理')).toBeInTheDocument();
		expect(screen.getByTestId('settings-scm-view-card')).toBeInTheDocument();
		expect(screen.getByTestId('settings-scm-input-card')).toBeInTheDocument();
		expect(screen.getByTestId('settings-scm-commit-card')).toBeInTheDocument();
	});

	it('开关点击回传取反值', () => {
		const prefs = createPrefs();
		renderSection(prefs);
		const toggle = screen.getByRole('switch', { name: '始终显示暂存的更改分组' });
		expect(toggle).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(toggle);
		expect(prefs.setAlwaysShowStagedChangesGroup).toHaveBeenCalledWith(true);
	});

	it('未跟踪文件下拉选择独立分组', () => {
		const prefs = createPrefs();
		renderSection(prefs);
		fireEvent.click(screen.getByRole('button', { name: '未跟踪的更改' }));
		fireEvent.click(screen.getByRole('option', { name: '独立分组' }));
		expect(prefs.setUntrackedChanges).toHaveBeenCalledWith('separate');
	});

	it('提交后操作下拉选择推送', () => {
		const prefs = createPrefs();
		renderSection(prefs);
		fireEvent.click(screen.getByRole('button', { name: '提交后操作' }));
		fireEvent.click(screen.getByRole('option', { name: '推送' }));
		expect(prefs.setPostCommitCommand).toHaveBeenCalledWith('push');
	});

	it('数字输入框展示当前值并可写回字号', () => {
		const prefs = createPrefs();
		renderSection(prefs);
		const fontSize = screen.getByRole('spinbutton', { name: '字号' });
		expect(fontSize).toHaveValue('13');
		fireEvent.change(fontSize, { target: { value: '20' } });
		expect(prefs.setInputFontSize).toHaveBeenCalledWith(20);
	});

	it('恢复默认按钮触发布局重置', () => {
		const prefs = createPrefs();
		renderSection(prefs);
		fireEvent.click(screen.getByTestId('settings-scm-reset'));
		expect(prefs.reset).toHaveBeenCalledTimes(1);
	});
});
