import type { AgentCustomization, ShellPermissionMode } from '../types/agentSettingsTypes';

export type { ShellPermissionMode };

export function getShellPermissionMode(agent: AgentCustomization | undefined): ShellPermissionMode {
	const a = agent ?? {};
	const m = a.shellPermissionMode;
	if (m === 'always' || m === 'rules' || m === 'ask_every_time') {
		return m;
	}
	if (a.confirmShellCommands === false) return 'always';
	if (a.skipSafeShellCommandsConfirm === false) return 'ask_every_time';
	// info 未显式设置三档时默认「总是执行」：高频开发命令（git add/commit、pnpm install/dev 等）
	// info 不再频繁弹审批卡，与主进程 readIdeInteractionSettings 的推断语义保持一致
	return 'always';
}

export function shellPermissionModeToAgentPatch(mode: ShellPermissionMode): Partial<AgentCustomization> {
	switch (mode) {
		case 'always':
			return { shellPermissionMode: 'always', confirmShellCommands: false };
		case 'rules':
			return { shellPermissionMode: 'rules', confirmShellCommands: true, skipSafeShellCommandsConfirm: true };
		case 'ask_every_time':
			return {
				shellPermissionMode: 'ask_every_time',
				confirmShellCommands: true,
				skipSafeShellCommandsConfirm: false,
			};
	}
}
