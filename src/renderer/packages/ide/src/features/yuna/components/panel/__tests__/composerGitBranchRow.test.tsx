import { render } from '@testing-library/react';
import { ComposerGitBranchRow } from '../../../../../../../agent-chat/src/components/panel/ComposerGitBranchRow';

type GitMetaState = {
	gitBranch: string;
	gitLines: string[];
	gitStatusOk: boolean;
	gitBranchPickerOpen: boolean;
};

type ShellContextMock = {
	__state: GitMetaState;
};

jest.mock('../../../../../../../agent-chat/src/components/panel/AgentCommandPermissionDropdown', () => ({
	AgentCommandPermissionDropdown: () => <div data-testid="command-permission" />,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerContextMeter', () => ({
	ComposerContextMeter: () => <div data-testid="context-meter" />,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerCostPill', () => ({
	ComposerCostPill: () => <div data-testid="cost-pill" />,
}));
jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => {
	const state: GitMetaState = {
		gitBranch: 'main',
		gitLines: [],
		gitStatusOk: false,
		gitBranchPickerOpen: false,
	};
	return {
		__state: state,
		useAppShellChromeCore: () => ({ shell: undefined, t: (key: string) => key }),
		useAppShellGitMeta: () => state,
		useAppShellGitActions: () => ({ setGitBranchPickerOpen: () => undefined }),
		useAppShellSettings: () => ({ agentCustomization: {}, setAgentCustomization: () => undefined }),
	};
});

const shellContextMock = jest.requireMock<ShellContextMock>('../../../../../../../agent-chat/src/components/shell/appShellContexts');

const contextMeter = {
	maxTokens: 100,
	usedEstimate: { tokens: 10, confidence: 'high' as const },
	windowTokens: 200,
	isDefaultMax: true,
};

/** 重置 Git 状态：每个用例显式声明当前主工作区是否仓库 */
function setGitStatusOk(gitStatusOk: boolean) {
	shellContextMock.__state.gitStatusOk = gitStatusOk;
}

// 无 Git：隐藏分支按钮，但保留执行命令权限与上下文用量
it('无 Git 时隐藏分支并保留权限与上下文', () => {
	setGitStatusOk(false);
	const { container, getByTestId } = render(
		<ComposerGitBranchRow contextMeter={contextMeter} />
	);
	expect(getByTestId('command-permission')).not.toBeNull();
	expect(getByTestId('context-meter')).not.toBeNull();
	expect(container.querySelector('.ref-composer-git-branch-trigger')).toBeNull();
});

// 有 Git：分支按钮与权限、上下文同时展示
it('有 Git 时展示分支按钮', () => {
	setGitStatusOk(true);
	const { container } = render(<ComposerGitBranchRow contextMeter={contextMeter} />);
	expect(container.querySelector('.ref-composer-git-branch-trigger')).not.toBeNull();
});
