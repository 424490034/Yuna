import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import type { AgentCommand } from '../types/agentSettingsTypes';
import type { ComposerPlusSkillItem } from '../components/menus/ComposerPlusMenu';
import type { TFunction } from '../i18n';
import {
	buildComposerCommandMenuRows,
	filterSlashMenuEntries,
	getSlashCommandTriggerAtCaret,
	mergeSlashMenuEntriesWithTemplates,
	renderPromptTemplateBody,
	resolveSlashMenuRow,
	type ComposerCommandMenuRow,
	type PromptTemplateMenuItem,
	type SlashMenuEntry,
	type SlashMenuRowItem,
	type SubcommandMenuRow,
} from '../utils/composerSlashCommands';
import type { ComposerClientCommandAction } from '../utils/composerClientCommands';
import { shouldIgnoreComposerKeyForIme } from '../utils/composerImeGuard';
import {
	buildSubcommandCommandLine,
	filterSubcommandEntries,
	resolveSubcommandCompletion,
	type SubcommandCompletionContext,
} from '../utils/composerSubcommandCompletion';
import type { ComposerMcpAssetSelection } from '../components/panel/useComposerMcpAssets';
import { parseMcpPromptTokens } from '../utils/composerMcpAssets';
import { filterSkillInvokeMenuItems, type SkillInvokeMenuItem } from '../utils/composerSkillInvocations';
import { sortSlashMenuEntriesByFrecency } from '../utils/composerCommandFrecency';
import { useSlashCommandFrecency } from './useSlashCommandFrecency';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import { snapshotDomRect, type CaretRectSnapshot } from '../utils/caretRectSnapshot';
import {
	applyComposerTextInsert,
	applySlashTokenInsert,
	createSkillInvokeChipElement,
	createSlashCommandChipElement,
	domPlainPrefixForAt,
	getCaretRectFromRichRoot,
	readSegmentsFromRoot,
	textBeforeCaretForAt,
} from '../utils/composerRichDom';
import type { AtComposerSlot } from '../hooks/useComposerAtMention';

type RichRefs = {
	hero: React.RefObject<HTMLDivElement | null>;
	bottom: React.RefObject<HTMLDivElement | null>;
	inline: React.RefObject<HTMLDivElement | null>;
};

/** 键盘/选中面向的可执行行（不含分组标题） */
export type ComposerMenuActionRow =
	| { kind: 'command'; row: SlashMenuRowItem }
	| { kind: 'skill'; row: SkillInvokeMenuItem }
	| { kind: 'subcommand'; row: SubcommandMenuRow };

export function useComposerSlashCommand(
	getSegmentsSetter: (slot: AtComposerSlot) => React.Dispatch<React.SetStateAction<ComposerSegment[]>>,
	richRefs: RichRefs,
	opts: {
		t: TFunction;
		userCommands?: AgentCommand[];
		/** 提示词模板清单（.yuna/prompts/*.md；合并菜单第三分组数据源，并入命令组） */
		promptTemplates?: PromptTemplateMenuItem[];
		/** MCP 提示模板/资源条目（补位到命令组末尾，同名不抢占） */
		mcpEntries?: SlashMenuEntry[];
		/** 技能清单（合并菜单「技能」分组数据源，复用 Plus 菜单同口径数据） */
		skills: ComposerPlusSkillItem[];
		sectionLabels: { commands: string; skills: string };
		/** 执行客户端动作命令（导航/模式切换） */
		onRunClientCommand?: (action: ComposerClientCommandAction) => void;
		/** 直接执行完整命令行（子命令 Enter 直执，执行后保留/恢复草稿；缺省时退化为采纳写入） */
		onRunInlineCommand?: (commandText: string) => void;
		/** 取回 MCP 提示模板/资源内容（失败返回 null）；tokens 为命令名后的位置参数 */
		onResolveMcpAsset?: (
			selection: ComposerMcpAssetSelection,
			tokens?: readonly string[]
		) => Promise<string | null>;
	}
) {
	const slashSlotRef = useRef<AtComposerSlot>('bottom');
	const [slashOpen, setSlashOpen] = useState(false);
	const [slashQuery, setSlashQuery] = useState('');
	// info 触发前缀语义：`./` 技能组优先，单 `/` 命令组优先
	const [preferSkills, setPreferSkills] = useState(false);
	const [slashHighlight, setSlashHighlight] = useState(0);
	const [slashCaretRect, setSlashCaretRect] = useState<CaretRectSnapshot | null>(null);
	const [subcommandCtx, setSubcommandCtx] = useState<SubcommandCompletionContext | null>(null);
	const subcommandCtxRef = useRef<SubcommandCompletionContext | null>(null);
	subcommandCtxRef.current = subcommandCtx;
	const lastSlashQueryRef = useRef('');
	// info 命令使用统计：同层按 frecency 排序，选中后记录
	const frecency = useSlashCommandFrecency();
	// info Enter 直执待发送标记：命令行 Enter 采纳后由 composer 触发一次发送（补全即提交语义）
	const pendingCommandSubmitRef = useRef(false);

	const mergedEntries = useMemo(
		() =>
			mergeSlashMenuEntriesWithTemplates(
				opts.userCommands,
				opts.promptTemplates,
				opts.mcpEntries
			),
		[opts.userCommands, opts.promptTemplates, opts.mcpEntries]
	);

	const commandRows = useMemo(() => {
		const filtered = filterSlashMenuEntries(mergedEntries, slashQuery);
		return sortSlashMenuEntriesByFrecency(filtered, slashQuery, frecency.usage).map((c) =>
			resolveSlashMenuRow(c, opts.t)
		);
	}, [mergedEntries, slashQuery, opts.t, frecency.usage]);

	const skillItems = useMemo(
		() => filterSkillInvokeMenuItems(opts.skills, slashQuery),
		[opts.skills, slashQuery]
	);

	/** 子命令候选行（仅在子命令补全上下文存在时生效） */
	const subcommandRows = useMemo<SubcommandMenuRow[]>(() => {
		if (!subcommandCtx) {
			return [];
		}
		const entry = mergedEntries.find((item) => item.name === subcommandCtx.commandName);
		if (!entry) {
			return [];
		}
		return filterSubcommandEntries(entry, subcommandCtx.query).map((sub) => ({
			name: sub.name,
			description: sub.description,
			...(sub.usage ? { usage: sub.usage } : {}),
			insertText: `/${entry.name} ${sub.name} `,
		}));
	}, [subcommandCtx, mergedEntries]);

	/** 含分组标题的展示行 */
	const menuRows = useMemo(() => {
		// info 子命令补全只展示子命令行，不混入命令/技能组
		if (subcommandCtx) {
			return subcommandRows.length > 0
				? [
						{ kind: 'header' as const, id: 'header-subcommands', label: opts.sectionLabels.commands },
						...subcommandRows.map((row) => ({ kind: 'subcommand' as const, row })),
					]
				: [];
		}
		return buildComposerCommandMenuRows({
			commandRows,
			skillItems,
			preferSkills,
			labels: opts.sectionLabels,
		});
	}, [subcommandCtx, subcommandRows, commandRows, skillItems, preferSkills, opts.sectionLabels]);

	/** 可执行行（键盘高亮/选中面向；与 menuRows 顺序一致，跳过标题） */
	const items = useMemo<ComposerMenuActionRow[]>(
		() => menuRows.filter((row): row is Exclude<ComposerCommandMenuRow, { kind: 'header' }> => row.kind !== 'header'),
		[menuRows]
	);

	const itemsRef = useRef(items);
	const hiRef = useRef(slashHighlight);
	useEffect(() => {
		itemsRef.current = items;
		hiRef.current = slashHighlight;
	}, [items, slashHighlight]);

	// info 动作回调经 ref 读取最新值，避免 menu 选中回调频繁重建
	const onRunClientCommandRef = useRef(opts.onRunClientCommand);
	onRunClientCommandRef.current = opts.onRunClientCommand;
	const onResolveMcpAssetRef = useRef(opts.onResolveMcpAsset);
	onResolveMcpAssetRef.current = opts.onResolveMcpAsset;
	// info 子命令直执执行器（缺省时退化为采纳写入）
	const onRunInlineCommandRef = useRef(opts.onRunInlineCommand);
	onRunInlineCommandRef.current = opts.onRunInlineCommand;
	const tRef = useRef(opts.t);
	tRef.current = opts.t;

	const closeSlashMenu = useCallback(() => {
		lastSlashQueryRef.current = '';
		setSubcommandCtx(null);
		setSlashOpen(false);
		setSlashCaretRect(null);
	}, []);

	const getRich = useCallback(() => {
		switch (slashSlotRef.current) {
			case 'hero':
				return richRefs.hero.current;
			case 'bottom':
				return richRefs.bottom.current;
			case 'inline':
				return richRefs.inline.current;
			default:
				return null;
		}
	}, [richRefs.hero, richRefs.bottom, richRefs.inline]);

	const syncSlashFromRich = useCallback(
		(root: HTMLElement, slot: AtComposerSlot) => {
			slashSlotRef.current = slot;
			// info 光标相对触发：`/`／`./` 及全角变体可在任意 token 边界弹出
			const fullText = domPlainPrefixForAt(root);
			const beforeCaret = textBeforeCaretForAt(root);
			const trigger = getSlashCommandTriggerAtCaret(fullText, beforeCaret.length);
			// info 命令名后空格进入子命令补全；普通斜杠 token 仍优先
			const sub = trigger
				? null
				: resolveSubcommandCompletion(fullText, beforeCaret.length, mergedEntries);
			if (!trigger && !sub) {
				closeSlashMenu();
				return;
			}
			const q = trigger ? trigger.query : (sub?.query ?? '');
			const prevQ = lastSlashQueryRef.current;
			lastSlashQueryRef.current = q;
			setSubcommandCtx(sub);
			setSlashQuery(q);
			setPreferSkills(trigger?.dotSlash ?? false);
			setSlashCaretRect(snapshotDomRect(getCaretRectFromRichRoot(root)));
			setSlashOpen(true);
			if (prevQ !== q) {
				setSlashHighlight(0);
			} else {
				setSlashHighlight((h) => {
					const len = itemsRef.current.length;
					if (len <= 0) return 0;
					return Math.min(Math.max(0, h), len - 1);
				});
			}
		},
		[closeSlashMenu, mergedEntries]
	);

	useEffect(() => {
		if (!slashOpen) {
			return;
		}
		let rafFollowUp = 0;
		const reposition = () => {
			const r = getRich();
			if (!r) {
				return;
			}
			const fullText = domPlainPrefixForAt(r);
			const beforeCaret = textBeforeCaretForAt(r);
			const hasRegular = getSlashCommandTriggerAtCaret(fullText, beforeCaret.length) !== null;
			const hasSubcommand =
				!hasRegular &&
				resolveSubcommandCompletion(fullText, beforeCaret.length, mergedEntries) !== null;
			if (!hasRegular && !hasSubcommand) {
				closeSlashMenu();
				return;
			}
			const rect = getCaretRectFromRichRoot(r);
			const snap = snapshotDomRect(rect);
			if (snap) {
				setSlashCaretRect(snap);
			}
		};
		const scheduleReposition = () => {
			cancelAnimationFrame(rafFollowUp);
			reposition();
			rafFollowUp = requestAnimationFrame(() => {
				rafFollowUp = 0;
				reposition();
			});
		};
		scheduleReposition();
		window.addEventListener('resize', scheduleReposition);
		window.addEventListener('scroll', scheduleReposition, true);
		const richRoot = getRich();
		const roRich =
			typeof ResizeObserver !== 'undefined' && richRoot ? new ResizeObserver(scheduleReposition) : null;
		if (richRoot && roRich) {
			roRich.observe(richRoot);
		}
		const docEl = typeof document !== 'undefined' ? document.documentElement : null;
		const roDoc =
			typeof ResizeObserver !== 'undefined' && docEl ? new ResizeObserver(scheduleReposition) : null;
		if (docEl && roDoc) {
			roDoc.observe(docEl);
		}
		const vv = typeof window !== 'undefined' ? window.visualViewport : null;
		if (vv) {
			vv.addEventListener('resize', scheduleReposition);
			vv.addEventListener('scroll', scheduleReposition);
		}
		const unsubLayout = window.yunaShell?.subscribeLayout?.(scheduleReposition);
		return () => {
			cancelAnimationFrame(rafFollowUp);
			window.removeEventListener('resize', scheduleReposition);
			window.removeEventListener('scroll', scheduleReposition, true);
			roRich?.disconnect();
			roDoc?.disconnect();
			if (vv) {
				vv.removeEventListener('resize', scheduleReposition);
				vv.removeEventListener('scroll', scheduleReposition);
			}
			unsubLayout?.();
		};
	}, [slashOpen, getRich, closeSlashMenu, mergedEntries]);

	const applySlashSelection = useCallback(
		(picked: ComposerMenuActionRow) => {
			const root = getRich();
			if (!root) {
				closeSlashMenu();
				return;
			}
			const setSeg = getSegmentsSetter(slashSlotRef.current);
			// info DOM 先改、再回读同步 segments：只替换令牌本身，前后正文与 chip 均保留
			const handlers = {
				onPreview: () => undefined,
				onStructureChange: () => setSeg(readSegmentsFromRoot(root)),
			};
			if (picked.kind === 'skill') {
				// info 技能行：转为 skill segment（wire 前缀 `./slug`），与 Plus 菜单插入产物一致
				applySlashTokenInsert(
					root,
					() => createSkillInvokeChipElement(newSegmentId(), picked.row.slug, picked.row.name),
					handlers
				);
				closeSlashMenu();
				return;
			}
			if (picked.kind === 'subcommand') {
				// info 子命令：只替换子命令 token，保留命令名与前置正文
				const ctx = subcommandCtxRef.current;
				if (ctx) {
					applyComposerTextInsert(
						root,
						ctx.tokenStart,
						ctx.tokenEnd,
						picked.row.insertText,
						handlers
					);
				}
				closeSlashMenu();
				return;
			}
			const insert = picked.row.insert;
			if (insert.type === 'action') {
				// info 客户端动作命令：先从草稿删除命令 token（防残留误发模型），再执行动作；不写入输入框
				const fullText = domPlainPrefixForAt(root);
				const beforeCaret = textBeforeCaretForAt(root);
				const trigger = getSlashCommandTriggerAtCaret(fullText, beforeCaret.length);
				if (trigger) {
					applyComposerTextInsert(root, trigger.start, trigger.end, '', handlers);
				}
				onRunClientCommandRef.current?.(insert.action);
			} else if (insert.type === 'mcp-prompt' || insert.type === 'mcp-resource') {
				// info MCP 提示模板/资源：先取回内容，成功后替换令牌，失败提示且不插入
				const resolveAsset = onResolveMcpAssetRef.current;
				if (resolveAsset) {
					// info 提示模板支持命令名后的位置参数（key=value 与顺序填充）
					const tokens =
						insert.type === 'mcp-prompt'
							? parseMcpPromptTokens(lastSlashQueryRef.current, picked.row.name)
							: [];
					void resolveAsset(insert, tokens)
						.then((text) => {
							if (!text) {
								message.error(tRef.current('slashCmd.mcpAssetFailed'));
								return;
							}
							const currentRoot = getRich();
							if (!currentRoot) {
								return;
							}
							applySlashTokenInsert(currentRoot, () => document.createTextNode(text), {
								onPreview: () => undefined,
								onStructureChange: () =>
									setSeg(readSegmentsFromRoot(currentRoot)),
							});
						})
						.catch(() => {
							message.error(tRef.current('slashCmd.mcpAssetFailed'));
						});
				}
			} else if (insert.type === 'chip') {
				applySlashTokenInsert(
					root,
					() => createSlashCommandChipElement(newSegmentId(), insert.chip),
					handlers
				);
			} else if (insert.type === 'text') {
				// info 提示词模板：仅替换令牌为模板正文，前后正文保持不动
				const text =
					picked.row.source === 'prompt'
						? renderPromptTemplateBody(insert.text, '')
						: insert.text;
				applySlashTokenInsert(root, () => document.createTextNode(text), handlers);
			}
			// info 记录命令使用（供同层补全按 frecency 排序）
			frecency.record(picked.row.name);
			closeSlashMenu();
		},
		[closeSlashMenu, getRich, getSegmentsSetter, frecency]
	);

	/** 避免 applySlashSelection 抖动 → handleSlashKeyDown 重建 → sharedComposerProps 连带失效 */
	const applySlashSelectionRef = useRef(applySlashSelection);
	applySlashSelectionRef.current = applySlashSelection;

	/**
	 * 直接执行高亮子命令（Enter）：从草稿删除已输入的整段命令 token 后执行完整命令行，
	 * 保留前置正文与附件；无执行器或上下文时返回 false，由调用方退化为采纳写入。
	 */
	const runInlineSubcommand = useCallback(
		(row: SubcommandMenuRow): boolean => {
			const executor = onRunInlineCommandRef.current;
			const ctx = subcommandCtxRef.current;
			const root = getRich();
			if (!executor || !ctx || !root) {
				return false;
			}
			const setSeg = getSegmentsSetter(slashSlotRef.current);
			// info 只删命令名+子命令 token，恢复草稿其余内容
			applyComposerTextInsert(root, ctx.start, ctx.tokenEnd, '', {
				onPreview: () => undefined,
				onStructureChange: () => setSeg(readSegmentsFromRoot(root)),
			});
			closeSlashMenu();
			executor(buildSubcommandCommandLine(ctx.commandName, row.name));
			return true;
		},
		[closeSlashMenu, getRich, getSegmentsSetter]
	);

	const handleSlashKeyDown = useCallback(
		(e: React.KeyboardEvent): boolean => {
			// info 组合输入期间不消费按键，避免 Enter 选命令或方向键抢候选词
			if (shouldIgnoreComposerKeyForIme(e)) {
				return false;
			}
			if (!slashOpen) {
				return false;
			}
			const list = itemsRef.current;
			if (list.length === 0) {
				if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					closeSlashMenu();
					return true;
				}
				if (e.key === 'Enter' && !e.shiftKey) {
					e.preventDefault();
					return true;
				}
				return false;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				setSlashHighlight((h) => (h + 1) % list.length);
				return true;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				setSlashHighlight((h) => (h - 1 + list.length) % list.length);
				return true;
			}
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				const hi = hiRef.current;
				const it = list[Math.min(hi, list.length - 1)];
				if (it) {
					// info 子命令行优先直执（执行后恢复草稿）；其余行保持既有采纳写入
					if (it.kind === 'subcommand' && runInlineSubcommand(it.row)) {
						return true;
					}
					// info 命令行 Enter 采纳后标记待发送：由 composer 在草稿回流后立即提交（不二次回车）
					pendingCommandSubmitRef.current = it.kind === 'command' && it.row.insert.type === 'chip';
					applySlashSelectionRef.current(it);
				}
				return true;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				closeSlashMenu();
				return true;
			}
			if (e.key === 'Tab') {
				e.preventDefault();
				const hi = hiRef.current;
				const it = list[Math.min(hi, list.length - 1)];
				if (it) {
					applySlashSelectionRef.current(it);
				}
				return true;
			}
			return false;
		},
		[slashOpen, closeSlashMenu, runInlineSubcommand]
	);

	return {
		slashMenuOpen: slashOpen,
		slashQuery,
		/** 含分组标题的展示行（命令 + 技能） */
		slashMenuRows: menuRows,
		/** 可执行行（键盘高亮/选中面向；不含标题） */
		slashMenuItems: items,
		slashMenuHighlight: slashHighlight,
		slashCaretRect,
		syncSlashFromRich,
		setSlashMenuHighlight: setSlashHighlight,
		applySlashSelection,
		handleSlashKeyDown,
		closeSlashMenu,
		/** 取回并清空「Enter 采纳命令后待提交」标记（composer 在草稿回流后据此触发发送） */
		consumePendingCommandSubmit: useCallback(() => {
			const pending = pendingCommandSubmitRef.current;
			pendingCommandSubmitRef.current = false;
			return pending;
		}, []),
	};
}
