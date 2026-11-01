import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getBuiltinPrompt, scanBuiltinPromptCatalogFromDir } from '../prompts/builtinPromptCatalog';
import {
	buildSchemeHost,
	buildAlwaysOnSchemeDocsSection,
	computeSettingsApproval,
	collectPromptDocs,
	MCP_PROMPT_DOC,
	MEMORY_PROMPT_DOC,
	RULE_PROMPT_DOC,
	SKILL_PROMPT_DOC,
	HISTORY_PROMPT_DOC,
	AGENT_PROMPT_DOC,
	PROC_PROMPT_DOC,
	LOCAL_PROMPT_DOC,
	IDE_PROMPT_DOC,
	SSH_PROMPT_DOC,
	ARTIFACT_PROMPT_DOC,
	CFG_PROMPT_DOC,
	SCHEME_PROMPT_DOCS,
	setSchemeHostMemoryBackendReader,
} from './ideUrlPromptDocs';
import { IdeUrlRouter } from './ideUrlRouterCore';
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
		expect(CFG_PROMPT_DOC).toContain('cfg://<命名空间>');
	});

	it('history:// 文档面含当前会话分支全量/折叠入口', () => {
		expect(HISTORY_PROMPT_DOC).toContain('history://current/full');
		expect(HISTORY_PROMPT_DOC).toContain('history://current/compacted');
	});

	it('多行文档面无字面反斜杠 n（防 join 笔误回归）', () => {
		for (const entry of SCHEME_PROMPT_DOCS) {
			expect(entry.doc).not.toContain('\\n');
		}
		expect(IDE_PROMPT_DOC).toContain('\n');
		expect(SSH_PROMPT_DOC).toContain('\n');
	});

	it('artifact:// 文档面含分页选择器与产物目录', () => {
		expect(ARTIFACT_PROMPT_DOC).toContain('artifact://<id>:1-3000');
		expect(ARTIFACT_PROMPT_DOC).toContain('.yuna/shell-output');
	});

	it('注册表：12 个 scheme 在列（含 cfg）；xd:// 与 attachment:// 刻意缺席', () => {
		const schemes = SCHEME_PROMPT_DOCS.map((entry) => entry.scheme);
		expect(schemes).toEqual(['skill', 'mcp', 'memory', 'rule', 'history', 'agent', 'proc', 'local', 'artifact', 'ide', 'ssh', 'cfg']);
		expect(schemes).not.toContain('xd');
		expect(schemes).not.toContain('attachment');
	});

	it('门禁：无读工具/无技能不广告 skill://；无规则不广告 rule://；mcp:// 恒广告', () => {
		const host = buildSchemeHost();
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
		// info 无交互 UI 时 cfg:// 不广告（settingsApproval 门）
		expect(joined).not.toContain('cfg://<命名空间>');
	});

	it('门禁：有读工具与技能与规则时全量在列', () => {
		const context: ResolveContext = {
			skills: [{ name: 'alpha', filePath: 'a/SKILL.md', baseDir: 'a' }],
			rules: [{ name: 'naming', content: 'x' }],
		};
		const host = buildSchemeHost({ hasSkillReader: true }, context);
		expect(host.skillUriAccess).toBe(true);
		expect(host.ruleCount).toBe(1);
		const joined = collectPromptDocs(host).join('\n');
		expect(joined).toContain('skill://<name>');
		expect(joined).toContain('rule://<name>');
	});

	it('门禁：有技能但无读工具时不广告 skill://（读协议不可达）', () => {
		const context: ResolveContext = {
			skills: [{ name: 'alpha', filePath: 'a/SKILL.md', baseDir: 'a' }],
		};
		const host = buildSchemeHost({ hasInteractiveUi: true }, context);
		expect(host.skillUriAccess).toBe(false);
		expect(collectPromptDocs(host).join('\n')).not.toContain('skill://<name>');
	});

	it('host 快照：memoryBackend 缺省 local、security 按设置缺省 false、outReplies 跟随交互 UI', () => {
		setSchemeHostMemoryBackendReader(undefined);
		const host = buildSchemeHost();
		expect(host.memoryBackend).toBe('local');
		expect(host.securityEnabled).toBe(false);
		expect(host.outReplies).toBe(false);
		// info 装配侧注入记忆后端读取器后同步真实值
		setSchemeHostMemoryBackendReader(() => 'mnemopi');
		try {
			expect(buildSchemeHost().memoryBackend).toBe('mnemopi');
		} finally {
			setSchemeHostMemoryBackendReader(undefined);
		}
		expect(buildSchemeHost({ hasInteractiveUi: true }).outReplies).toBe(true);
	});

	it('settingsApproval：主会话（有 UI 非子代理）为真；子代理/无 UI 为假', () => {
		// info 主会话：有交互 UI 且非子代理 → 可审批
		expect(computeSettingsApproval({ hasInteractiveUi: true, isSubagent: false })).toBe(true);
		expect(buildSchemeHost({ hasInteractiveUi: true, isSubagent: false }).settingsApproval).toBe(true);
		// info 子代理：即使有界面上下文也不可审批
		expect(buildSchemeHost({ hasInteractiveUi: true, isSubagent: true }).settingsApproval).toBe(false);
		// info 无交互 UI（headless/RPC）：不可审批
		expect(buildSchemeHost({ hasInteractiveUi: false }).settingsApproval).toBe(false);
		// info 事实缺省：保守为 false
		expect(buildSchemeHost().settingsApproval).toBe(false);
		expect(computeSettingsApproval(undefined)).toBe(false);
	});
});

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
	let dir = __dirname;
	for (let i = 0; i < 8; i += 1) {
		const candidate = path.join(dir, 'resources', 'builtin-prompts');
		if (fs.existsSync(candidate)) {
			return candidate;
		}
		dir = path.dirname(dir);
	}
	throw new Error('builtin-prompts 资源根未定位到');
}

describe('scheme 文档面 md 资产（urlscheme 分类）', () => {
	it('仓库 urlscheme 目录含全部 12 个 url.<scheme> 条目且正文与 fallback 常量逐字一致', () => {
		scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
		// info 注册表已在扫描后填充（模块级常量在无目录时已按 fallback 求值，此处比对 md 正文）
		const expectedByScheme: Record<string, string> = {
			skill: SKILL_PROMPT_DOC,
			mcp: MCP_PROMPT_DOC,
			memory: MEMORY_PROMPT_DOC,
			rule: RULE_PROMPT_DOC,
			history: HISTORY_PROMPT_DOC,
			agent: AGENT_PROMPT_DOC,
			proc: PROC_PROMPT_DOC,
			local: LOCAL_PROMPT_DOC,
			artifact: ARTIFACT_PROMPT_DOC,
			ide: IDE_PROMPT_DOC,
			ssh: SSH_PROMPT_DOC,
			cfg: CFG_PROMPT_DOC,
		};
		for (const [scheme, fallbackDoc] of Object.entries(expectedByScheme)) {
			const def = getBuiltinPrompt(`url.${scheme}`);
			expect(def).not.toBeNull();
			expect(def?.category).toBe('urlscheme');
			expect(def?.defaultText).toBe(fallbackDoc);
		}
	});

	it('目录存在时导出常量以 md 正文为数据源（模块重载求值）', () => {
		const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urlscheme-md-'));
		try {
			fs.writeFileSync(
				path.join(tmpRoot, 'url-skill.md'),
				['---', 'key: url.skill', 'title: t', 'category: urlscheme', 'version: 1', '---', '', 'md 正文技能行'].join('\n'),
				'utf8',
			);
			// info 模块级常量在加载期经 resolvePromptText 求值：先扫描目录再隔离重载
			let reloaded: typeof import('./ideUrlPromptDocs') | undefined;
			jest.isolateModules(() => {
				// eslint-disable-next-line @typescript-eslint/no-require-imports
				const catalog = require('../prompts/builtinPromptCatalog') as typeof import('../prompts/builtinPromptCatalog');
				catalog.scanBuiltinPromptCatalogFromDir(tmpRoot);
				// eslint-disable-next-line @typescript-eslint/no-require-imports
				reloaded = require('./ideUrlPromptDocs') as typeof import('./ideUrlPromptDocs');
			});
			expect(reloaded?.SKILL_PROMPT_DOC).toBe('md 正文技能行');
			// info 目录缺条目的 scheme 回退内置文本（无 md 也能工作）
			expect(reloaded?.MCP_PROMPT_DOC).toBe(MCP_PROMPT_DOC);
		} finally {
			fs.rmSync(tmpRoot, { recursive: true, force: true });
			scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
		}
	});
});

describe('恒注入 scheme 文档段（xdev 关闭时 system 仍广告已注册 scheme）', () => {
	afterEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('已注册 handler 的 promptDoc 恒出现在文档段（不依赖 xd 运行时）', () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		router.register({
			scheme: 'demo',
			spec: { backing: 'virtual', selectors: 'none', immutable: true },
			async resolve(url) {
				return { url: url.href, content: '', contentType: 'text/plain' };
			},
			promptDoc: () => 'demo://<x> — 恒广告示例 scheme。',
		});
		const section = buildAlwaysOnSchemeDocsSection();
		expect(section).toContain('### 内部 URL 资源');
		expect(section).toContain('demo://<x> — 恒广告示例 scheme。');
	});

	it('无已注册 handler 时空串（零注入）', () => {
		IdeUrlRouter.resetForTests();
		expect(buildAlwaysOnSchemeDocsSection()).toBe('');
	});
});
