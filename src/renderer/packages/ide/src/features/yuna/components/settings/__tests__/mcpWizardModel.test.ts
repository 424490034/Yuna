/**
 * MCP 添加向导纯函数测试
 * 覆盖：密钥掩码、阶段状态推进、步骤校验、审查摘要真实值与掩码。
 */

import type { McpServerConfig } from '../../../../../../../agent-chat/src/types/mcpTypes';
import {
	MCP_WIZARD_PHASES,
	buildMcpWizardReviewRows,
	isMcpWizardStepValid,
	maskMcpSecret,
	resolveMcpWizardPhaseStates,
} from '../../../../../../../agent-chat/src/components/settings/mcpWizardModel';

/** 构造测试用 MCP 配置（默认 stdio） */
function makeConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
	return {
		id: 'ide.test-server',
		name: '',
		enabled: true,
		transport: 'stdio',
		command: '',
		args: [],
		env: {},
		...(overrides as Partial<McpServerConfig>),
	};
}

describe('mcpWizardModel', () => {
	it('阶段顺序固定为 6 段', () => {
		expect(MCP_WIZARD_PHASES).toEqual(['name', 'transport', 'connection', 'auth', 'scope', 'review']);
	});

	it('按当前步计算当前/完成/未开始三态', () => {
		expect(resolveMcpWizardPhaseStates(2)).toEqual([
			'completed',
			'completed',
			'current',
			'pending',
			'pending',
			'pending',
		]);
		expect(resolveMcpWizardPhaseStates(0)[0]).toBe('current');
	});

	it('密钥仅返回固定掩码，绝不回显明文', () => {
		expect(maskMcpSecret('super-secret')).toBe('••••••');
		expect(maskMcpSecret('   ')).toBe('');
		expect(maskMcpSecret(undefined)).toBe('');
	});

	it('名称步与连接步按真实字段校验', () => {
		expect(isMcpWizardStepValid(0, makeConfig({ name: '' }))).toBe(false);
		expect(isMcpWizardStepValid(0, makeConfig({ name: 'Filesystem' }))).toBe(true);
		expect(isMcpWizardStepValid(2, makeConfig({ transport: 'stdio', command: '' }))).toBe(false);
		expect(isMcpWizardStepValid(2, makeConfig({ transport: 'stdio', command: 'npx' }))).toBe(true);
		expect(isMcpWizardStepValid(2, makeConfig({ transport: 'http', url: '' }))).toBe(false);
		expect(isMcpWizardStepValid(2, makeConfig({ transport: 'http', url: 'https://x/mcp' }))).toBe(true);
	});

	it('审查摘要展示真实 Name/Transport/Command/URL/Auth/Scope 且隐藏密钥', () => {
		const rows = buildMcpWizardReviewRows(
			makeConfig({
				name: 'Filesystem',
				transport: 'stdio',
				command: 'npx',
				args: ['-y', 'pkg'],
				env: { API_KEY: 'super-secret' },
				url: 'https://ignored.example/mcp',
			}),
		);

		expect(rows).toEqual([
			{ key: 'name', value: 'Filesystem' },
			{ key: 'transport', value: 'stdio' },
			{ key: 'command', value: 'npx -y pkg' },
			{ key: 'url', value: '' },
			{ key: 'auth', value: 'API_KEY=••••••' },
			{ key: 'scope', value: 'ide' },
		]);
		expect(JSON.stringify(rows)).not.toContain('super-secret');
	});

	it('远程传输展示 URL 与请求头掩码，命令留空', () => {
		const rows = buildMcpWizardReviewRows(
			makeConfig({
				name: 'Remote',
				transport: 'http',
				command: 'should-not-show',
				url: 'https://remote.example/mcp',
				headers: { Authorization: 'Bearer abc123' },
			}),
		);

		expect(rows.find((row) => row.key === 'command')?.value).toBe('');
		expect(rows.find((row) => row.key === 'url')?.value).toBe('https://remote.example/mcp');
		expect(rows.find((row) => row.key === 'auth')?.value).toBe('Authorization=••••••');
		expect(JSON.stringify(rows)).not.toContain('abc123');
	});
});
