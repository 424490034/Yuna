// info Composer 浮层纯构造：技能 chip 插入与四菜单配置拼装（便于单测与行数收敛）
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { useComposerAtMention } from '../../hooks/useComposerAtMention';
import type { useComposerSlashCommand } from '../../hooks/useComposerSlashCommand';
import type { useComposerUrlCompletion } from '../../hooks/useComposerUrlCompletion';
import type { ComposerPlusKnowledgeBaseItem, ComposerMode, ComposerPlusMcpItem, ComposerPlusSkillItem } from '../menus/ComposerPlusMenu';
import { newSegmentId, type ComposerSegment } from '../../utils/composerSegments';
import type { ComposerOverlaysConfig } from './ComposerOverlays';

// info 行首 `./slug ` 技能调用文本（与 IDE 插入侧同口径）
const LEADING_SKILL_INVOKE_RE = /^\s*\.\/[\w.-]+(?:\s+|$)/;

/** 插入技能 chip：替换行首已有技能调用/`./slug` 文本，避免重复；slug 非法时返回 null */
export function insertSkillSegment(
	prev: ComposerSegment[],
	slug: string,
	name: string
): ComposerSegment[] | null {
	const normalizedSlug = String(slug ?? '')
		.trim()
		.replace(/^\.\//, '');
	if (!normalizedSlug) {
		return null;
	}
	const skillSeg: ComposerSegment = {
		id: newSegmentId(),
		kind: 'skill',
		slug: normalizedSlug,
		name: String(name ?? '').trim() || normalizedSlug,
	};
	const next = [...prev];
	const first = next[0];
	if (first?.kind === 'skill') {
		next[0] = skillSeg;
		return next;
	}
	if (first?.kind === 'text' && LEADING_SKILL_INVOKE_RE.test(first.text)) {
		const rest = first.text.replace(LEADING_SKILL_INVOKE_RE, '');
		if (rest.length > 0) {
			next[0] = { ...first, text: rest };
			return [skillSeg, ...next];
		}
		next.shift();
		return [skillSeg, ...next];
	}
	return [skillSeg, ...next];
}

// info 配置拼装入参
export interface BuildComposerOverlaysConfigArgs {
	// info + 菜单状态与锚点
	plusMenuOpen: boolean;
	setPlusMenuOpen: Dispatch<SetStateAction<boolean>>;
	composerMode: ComposerMode;
	onSelectMode?: (mode: ComposerMode) => void;
	plusAnchorRef: RefObject<HTMLDivElement | null>;
	// info + 菜单数据与选择回调
	skills: ComposerPlusSkillItem[];
	onInsertSkill: (slug: string, name: string) => void;
	// info 本轮联网搜索开关（宿主传入时展示切换行）
	webSearch?: boolean;
	onToggleWebSearch?: (next: boolean) => void;
	knowledgeBases: ComposerPlusKnowledgeBaseItem[];
	knowledgeBasesLoading?: boolean;
	knowledgeBasesError?: boolean;
	selectedKnowledgeBaseIds: number[];
	onToggleKnowledgeBase: (id: number) => void;
	// info MCP 列表、加载/失败态与启停/重试回调（真实 mcp:* 通道）
	mcpServers: ComposerPlusMcpItem[];
	mcpLoading?: boolean;
	mcpError?: boolean;
	onReloadMcp?: () => void;
	onToggleMcpServer: (id: string, nextEnabled: boolean) => Promise<void>;
	onRetryMcpServer: (id: string) => Promise<void>;
	// info 三套浮层状态机
	atMention: ReturnType<typeof useComposerAtMention>;
	slashCommand: ReturnType<typeof useComposerSlashCommand>;
	urlCompletion: ReturnType<typeof useComposerUrlCompletion>;
}

/** 拼装四菜单配置：锚点/打开状态/选择回调一一对应菜单属性 */
export function buildComposerOverlaysConfig(
	args: BuildComposerOverlaysConfigArgs
): ComposerOverlaysConfig {
	const { atMention, slashCommand, urlCompletion } = args;
	return {
		plusMenu: {
			open: args.plusMenuOpen,
			onClose: () => args.setPlusMenuOpen(false),
			anchorRef: args.plusAnchorRef,
			mode: args.composerMode,
			onSelectMode: (mode) => {
				args.onSelectMode?.(mode);
				args.setPlusMenuOpen(false);
			},
			skills: args.skills,
			onInsertSkill: args.onInsertSkill,
			webSearch: args.webSearch === true,
			onToggleWebSearch: args.onToggleWebSearch,
			knowledgeBases: args.knowledgeBases,
			knowledgeBasesLoading: args.knowledgeBasesLoading === true,
			knowledgeBasesError: args.knowledgeBasesError === true,
			selectedKnowledgeBaseIds: args.selectedKnowledgeBaseIds,
			onToggleKnowledgeBase: args.onToggleKnowledgeBase,
			mcpServers: args.mcpServers,
			mcpLoading: args.mcpLoading === true,
			mcpError: args.mcpError === true,
			onReloadMcp: args.onReloadMcp,
			onToggleMcpServer: args.onToggleMcpServer,
			onRetryMcpServer: args.onRetryMcpServer,
		},
		atMenu: {
			open: atMention.atMenuOpen,
			items: atMention.atMenuItems,
			fileSearchLoading: atMention.atMenuFileSearchLoading,
			breadcrumb: atMention.atMenuBreadcrumb,
			onSubmenu: atMention.openAtSubmenu,
			highlightIndex: atMention.atMenuHighlight,
			caretRect: atMention.atCaretRect,
			onHighlight: atMention.setAtMenuHighlight,
			onSelect: atMention.applyAtSelection,
			onClose: atMention.closeAtMenu,
		},
		slashMenu: {
			open: slashCommand.slashMenuOpen,
			query: slashCommand.slashQuery,
			rows: slashCommand.slashMenuRows,
			highlightIndex: slashCommand.slashMenuHighlight,
			caretRect: slashCommand.slashCaretRect,
			onHighlight: slashCommand.setSlashMenuHighlight,
			onSelect: slashCommand.applySlashSelection,
			onClose: slashCommand.closeSlashMenu,
		},
		urlMenu: {
			open: urlCompletion.urlMenuOpen,
			items: urlCompletion.urlMenuItems,
			highlightIndex: urlCompletion.urlMenuHighlight,
			caretRect: urlCompletion.urlCaretRect,
			onHighlight: urlCompletion.setUrlMenuHighlight,
			onSelect: urlCompletion.applyUrlSelection,
			onClose: urlCompletion.closeUrlMenu,
		},
	};
}
