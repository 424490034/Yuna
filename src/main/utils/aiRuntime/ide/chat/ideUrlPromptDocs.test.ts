import {
	buildSchemeHost,
	collectPromptDocs,
	MCP_PROMPT_DOC,
	MEMORY_PROMPT_DOC,
	RULE_PROMPT_DOC,
	SKILL_PROMPT_DOC,
	HISTORY_PROMPT_DOC,
	AGENT_PROMPT_DOC,
	PROC_PROMPT_DOC,
	LOCAL_PROMPT_DOC,
	SCHEME_PROMPT_DOCS,
} from './ideUrlPromptDocs';
import type { ResolveContext } from './ideUrlRouterTypes';

describe('promptDoc 文档面', () => {
	it('每文档面含 scheme 用法示例串', () => {
		expect(SKILL_PROMPT_DOC).toContain('skill://<name>');
		expect(MCP_PROMPT_DOC).toContain('mcp://<resource-uri>');
		expect(MEMORY_PROMPT_DOC).toContain('memory://root');
		expect(RULE_PROMPT_DOC).toContain('rule://<name>');
		expect(HISTORY_PROMPT_DOC).toContain('history://<threadId>');
		expect(AGENT_PROMPT_DOC).toContain('agent://<taskId>');
		expect(PROC_PROMPT_DOC).toContain('proc://<id>/kill');
		expect(LOCAL_PROMPT_DOC).toContain('local://<path>');
	});

	it('注册表：11 个 scheme 在列；xd:// 与 attachment:// 刻意缺席', () => {
		const schemes = SCHEME_PROMPT_DOCS.map((entry) => entry.scheme);
		expect(schemes).toEqual(['skill', 'mcp', 'memory', 'rule', 'history', 'agent', 'proc', 'local', 'artifact', 'ide', 'ssh']);
		expect(schemes).not.toContain('xd');
		expect(schemes).not.toContain('attachment');
	});

	it('门禁：无技能不广告 skill://；无规则不广告 rule://；mcp:// 恒广告', () => {
		const host = buildSchemeHost({});
		expect(host.skillUriAccess).toBe(false);
		expect(host.ruleCount).toBe(0);
		const joined = collectPromptDocs(host).join('\n');
		expect(joined).not.toContain('skill://<name>');
		expect(joined).not.toContain('rule://<name>');
		expect(joined).toContain('mcp://');
		expect(joined).toContain('memory://root');
		expect(joined).toContain('history://');
		expect(joined).toContain('agent://');
		expect(joined).toContain('proc://');
		expect(joined).toContain('local://');
	});

	it('门禁：有技能与规则时全量在列', () => {
		const context: ResolveContext = {
			skills: [{ name: 'alpha', filePath: 'a/SKILL.md', baseDir: 'a' }],
			rules: [{ name: 'naming', content: 'x' }],
		};
		const host = buildSchemeHost(context);
		expect(host.skillUriAccess).toBe(true);
		expect(host.ruleCount).toBe(1);
		const joined = collectPromptDocs(host).join('\n');
		expect(joined).toContain('skill://<name>');
		expect(joined).toContain('rule://<name>');
	});

	it('host 快照简化语义：memoryBackend=local、security/settings 恒 false', () => {
		const host = buildSchemeHost(undefined);
		expect(host.memoryBackend).toBe('local');
		expect(host.securityEnabled).toBe(false);
		expect(host.settingsApproval).toBe(false);
	});
});
