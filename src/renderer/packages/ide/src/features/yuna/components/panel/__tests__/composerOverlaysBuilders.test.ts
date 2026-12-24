// info 面板浮层纯构造测试：MCP 列表与回调透传，技能 chip 插入回归
import { createRef } from 'react';
import type { ComposerPlusMcpItem, ComposerPlusSkillItem } from '../../../../../../../agent-chat/src/components/menus/ComposerPlusMenu';
import type { useComposerAtMention } from '../../../../../../../agent-chat/src/hooks/useComposerAtMention';
import type { useComposerSlashCommand } from '../../../../../../../agent-chat/src/hooks/useComposerSlashCommand';
import type { useComposerUrlCompletion } from '../../../../../../../agent-chat/src/hooks/useComposerUrlCompletion';
import { buildComposerOverlaysConfig, insertSkillSegment } from '../../../../../../../agent-chat/src/components/panel/composerOverlaysBuilders';
import type { ComposerSegment } from '../../../../../../../agent-chat/src/utils/composerSegments';

// info 三套浮层状态机在纯构造测试中只需占位对象
const atMention = {
	atMenuOpen: false,
	atMenuItems: [],
	atMenuFileSearchLoading: false,
	atMenuBreadcrumb: null,
	atCaretRect: null,
	atMenuHighlight: 0,
	openAtSubmenu: () => undefined,
	setAtMenuHighlight: () => undefined,
	applyAtSelection: () => undefined,
	closeAtMenu: () => undefined,
} as unknown as ReturnType<typeof useComposerAtMention>;
const slashCommand = {} as ReturnType<typeof useComposerSlashCommand>;
const urlCompletion = {} as ReturnType<typeof useComposerUrlCompletion>;

// info 构造 + 菜单配置入参
function buildArgs() {
	const anchorRef = createRef<HTMLDivElement>();
	const skills: ComposerPlusSkillItem[] = [
		{ id: 's1', name: '代码审查', slug: 'code-review', description: '审查改动' },
	];
	const mcpServers: ComposerPlusMcpItem[] = [
		{ id: 'srv-1', name: 'Docs', enabled: true, transport: 'stdio', status: 'connected', toolsCount: 2 },
	];
	const onToggleMcpServer = async (): Promise<void> => undefined;
	const onRetryMcpServer = async (): Promise<void> => undefined;
	return {
		plusMenuOpen: true,
		setPlusMenuOpen: () => undefined,
		composerMode: 'agent' as const,
		plusAnchorRef: anchorRef,
		skills,
		onInsertSkill: () => undefined,
		knowledgeBases: [{ id: 12, name: '产品库' }],
		selectedKnowledgeBaseIds: [12],
		onToggleKnowledgeBase: () => undefined,
		mcpServers,
		onToggleMcpServer,
		onRetryMcpServer,
		atMention,
		slashCommand,
		urlCompletion,
	};
}

describe('buildComposerOverlaysConfig', () => {
	// info MCP 列表与启停/重试回调原样透传给菜单
	it('透传 MCP 列表与回调', () => {
		const args = buildArgs();
		const config = buildComposerOverlaysConfig(args);
		expect(config.plusMenu.mcpServers).toBe(args.mcpServers);
		expect(config.plusMenu.onToggleMcpServer).toBe(args.onToggleMcpServer);
		expect(config.plusMenu.onRetryMcpServer).toBe(args.onRetryMcpServer);
		// info 嵌入面板无设置页：不传打开设置回调（菜单自动隐藏该入口）
		expect(config.plusMenu.onOpenMcpSettings).toBeUndefined();
	});

	// info 技能与知识库既有透传行为回归
	it('保留技能与知识库透传', () => {
		const args = buildArgs();
		const config = buildComposerOverlaysConfig(args);
		expect(config.plusMenu.skills).toBe(args.skills);
		expect(config.plusMenu.knowledgeBases).toBe(args.knowledgeBases);
		expect(config.plusMenu.selectedKnowledgeBaseIds).toBe(args.selectedKnowledgeBaseIds);
	});
});

describe('insertSkillSegment', () => {
	// info + 菜单插入技能必须产出 skill 片段（非纯文本 ./slug）
	it('插入结构化 skill 片段', () => {
		const prev: ComposerSegment[] = [{ id: 't1', kind: 'text', text: '帮我看看' }];
		const next = insertSkillSegment(prev, 'code-review', '代码审查');
		expect(next?.[0]).toMatchObject({ kind: 'skill', slug: 'code-review', name: '代码审查' });
		expect(next?.[1]).toEqual(prev[0]);
	});

	// info 已存在行首技能片段时替换而不是重复插入
	it('替换已有行首技能片段', () => {
		const prev: ComposerSegment[] = [
			{ id: 'k1', kind: 'skill', slug: 'old', name: '旧技能' },
			{ id: 't1', kind: 'text', text: '继续' },
		];
		const next = insertSkillSegment(prev, 'new-skill', '新技能');
		expect(next).toHaveLength(2);
		expect(next?.[0]).toMatchObject({ kind: 'skill', slug: 'new-skill' });
	});
});
