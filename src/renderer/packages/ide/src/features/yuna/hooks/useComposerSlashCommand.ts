import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentCommand } from '../types/agentSettingsTypes';
import type { ComposerPlusSkillItem } from '../components/menus/ComposerPlusMenu';
import type { TFunction } from '../i18n';
import {
	buildComposerCommandMenuRows,
	filterSlashMenuEntries,
	getLeadingSlashCommandQuery,
	matchMenuPrefix,
	mergeSlashMenuEntriesWithTemplates,
	renderPromptTemplateBody,
	resolveSlashMenuRow,
	type ComposerCommandMenuRow,
	type PromptTemplateMenuItem,
	type SlashMenuRowItem,
} from '../utils/composerSlashCommands';
import { filterSkillInvokeMenuItems, type SkillInvokeMenuItem } from '../utils/composerSkillInvocations';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import { snapshotDomRect, type CaretRectSnapshot } from '../utils/caretRectSnapshot';
import { getCaretRectFromRichRoot, readSegmentsFromRoot, textBeforeCaretForAt } from '../utils/composerRichDom';
import type { AtComposerSlot } from '../hooks/useComposerAtMention';

type RichRefs = {
	hero: React.RefObject<HTMLDivElement | null>;
	bottom: React.RefObject<HTMLDivElement | null>;
	inline: React.RefObject<HTMLDivElement | null>;
};

/** 键盘/选中面向的可执行行（不含分组标题） */
export type ComposerMenuActionRow =
	| { kind: 'command'; row: SlashMenuRowItem }
	| { kind: 'skill'; row: SkillInvokeMenuItem };

export function useComposerSlashCommand(
	getSegmentsSetter: (slot: AtComposerSlot) => React.Dispatch<React.SetStateAction<ComposerSegment[]>>,
	richRefs: RichRefs,
	opts: {
		t: TFunction;
		userCommands?: AgentCommand[];
		/** 提示词模板清单（.yuna/prompts/*.md；合并菜单第三分组数据源，并入命令组） */
		promptTemplates?: PromptTemplateMenuItem[];
		/** 技能清单（合并菜单「技能」分组数据源，复用 Plus 菜单同源数据） */
		skills: ComposerPlusSkillItem[];
		sectionLabels: { commands: string; skills: string };
	}
) {
	const slashSlotRef = useRef<AtComposerSlot>('bottom');
	const [slashOpen, setSlashOpen] = useState(false);
	const [slashQuery, setSlashQuery] = useState('');
	// info 触发前缀语义：`./` 技能组优先，单 `/` 命令组优先
	const [preferSkills, setPreferSkills] = useState(false);
	const [slashHighlight, setSlashHighlight] = useState(0);
	const [slashCaretRect, setSlashCaretRect] = useState<CaretRectSnapshot | null>(null);
	const lastSlashQueryRef = useRef('');

	const mergedEntries = useMemo(
		() => mergeSlashMenuEntriesWithTemplates(opts.userCommands, opts.promptTemplates),
		[opts.userCommands, opts.promptTemplates]
	);

	const commandRows = useMemo(() => {
		const filtered = filterSlashMenuEntries(mergedEntries, slashQuery);
		return filtered.map((c) => resolveSlashMenuRow(c, opts.t));
	}, [mergedEntries, slashQuery, opts.t]);

	const skillItems = useMemo(
		() => filterSkillInvokeMenuItems(opts.skills, slashQuery),
		[opts.skills, slashQuery]
	);

	/** 含分组标题的展示行 */
	const menuRows = useMemo(
		() =>
			buildComposerCommandMenuRows({
				commandRows,
				skillItems,
				preferSkills,
				labels: opts.sectionLabels,
			}),
		[commandRows, skillItems, preferSkills, opts.sectionLabels]
	);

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

	const closeSlashMenu = useCallback(() => {
		lastSlashQueryRef.current = '';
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
			const segs = readSegmentsFromRoot(root);
			const firstText = segs[0]?.kind === 'text' ? segs[0].text : '';
			// info 合并菜单触发前缀：`/`／`./` 及全角变体（matchMenuPrefix 统一判定）
			const prefixMatch = matchMenuPrefix(firstText);
			if (segs.length !== 1 || segs[0]?.kind !== 'text' || !prefixMatch) {
				closeSlashMenu();
				return;
			}
			const plainPrefix = textBeforeCaretForAt(root);
			const q = getLeadingSlashCommandQuery(firstText, plainPrefix);
			if (q === null) {
				closeSlashMenu();
				return;
			}
			const prevQ = lastSlashQueryRef.current;
			lastSlashQueryRef.current = q;
			setSlashQuery(q);
			setPreferSkills(prefixMatch.dotSlash);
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
		[closeSlashMenu]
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
			const segs = readSegmentsFromRoot(r);
			const firstText = segs[0]?.kind === 'text' ? segs[0].text : '';
			if (segs.length !== 1 || segs[0]?.kind !== 'text' || !matchMenuPrefix(firstText)) {
				closeSlashMenu();
				return;
			}
			const plainPrefix = textBeforeCaretForAt(r);
			if (getLeadingSlashCommandQuery(firstText, plainPrefix) === null) {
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
	}, [slashOpen, getRich, closeSlashMenu]);

	const applySlashSelection = useCallback(
		(picked: ComposerMenuActionRow) => {
			const root = getRich();
			if (!root) {
				closeSlashMenu();
				return;
			}
			const segs = readSegmentsFromRoot(root);
			const firstText = segs[0]?.kind === 'text' ? segs[0].text : '';
			const prefixMatch = matchMenuPrefix(firstText);
			if (segs.length !== 1 || segs[0]?.kind !== 'text' || !prefixMatch) {
				closeSlashMenu();
				return;
			}
			// info 剥离前缀 token（含全角变体），余文作为参数区保留
			const nonSpaceAfter = firstText.slice(prefixMatch.len).match(/^\S*/);
			const cmdLen = prefixMatch.len + (nonSpaceAfter ? nonSpaceAfter[0]!.length : 0);
			const tail = firstText.slice(cmdLen);
			const setSeg = getSegmentsSetter(slashSlotRef.current);
			if (picked.kind === 'skill') {
				// info 技能行：转为 skill segment（wire 前缀 `./slug`），与 Plus 菜单插入产物一致
				setSeg([
					{ id: newSegmentId(), kind: 'skill', slug: picked.row.slug, name: picked.row.name },
					{ id: newSegmentId(), kind: 'text', text: tail.replace(/^\s+/, '') },
				]);
				closeSlashMenu();
				return;
			}
			if (picked.row.insert.type === 'chip') {
				setSeg([
					{ id: newSegmentId(), kind: 'command', command: picked.row.insert.chip },
					{ id: newSegmentId(), kind: 'text', text: tail.replace(/^\s+/, '') },
				]);
			} else if (picked.row.insert.type === 'text') {
				const rest = tail.replace(/^\s+/, '');
				// info 提示词模板：含 {{args}} 占位符时占位符注入余文，无占位符沿用「正文+余文」拼接
				const text =
					picked.row.source === 'prompt'
						? renderPromptTemplateBody(picked.row.insert.text, rest)
						: picked.row.insert.text + rest;
				setSeg([{ id: newSegmentId(), kind: 'text', text }]);
			}
			closeSlashMenu();
		},
		[closeSlashMenu, getRich, getSegmentsSetter]
	);

	/** 避免 applySlashSelection 抖动 → handleSlashKeyDown 重建 → sharedComposerProps 连带失效 */
	const applySlashSelectionRef = useRef(applySlashSelection);
	applySlashSelectionRef.current = applySlashSelection;

	const handleSlashKeyDown = useCallback(
		(e: React.KeyboardEvent): boolean => {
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
		[slashOpen, closeSlashMenu]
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
	};
}
