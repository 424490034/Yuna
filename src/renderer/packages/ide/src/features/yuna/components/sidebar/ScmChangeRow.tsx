import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n';
import { statusBadgeClass } from './scmShared';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';

/** 变更行操作集合（由组组件按 rootKey 装配；discardFolder 供树目录行使用，缺省时不提供目录批量丢弃） */
export type ScmRowActions = {
	stage: (rel: string) => void;
	unstage: (rel: string) => void;
	discard: (rel: string) => void;
	/** 目录级丢弃（挂确认后组合执行 checkout+clean；未装配时目录行不显示丢弃入口） */
	discardFolder?: (rel: string) => void;
	openFile: (rel: string) => void;
	openChange: (rel: string) => void;
	/** 打开合并编辑器（三栏冲突解决；仅冲突分区装配后提供入口） */
	openMergeEditor?: (rel: string) => void;
	copyPath: (rel: string) => void;
	reveal: (rel: string) => void;
};

type Props = {
	/** 工作区相对路径 */
	rel: string;
	/** porcelain XY 状态（文件树徽标同源） */
	xy: string;
	/** 分区：staged / unstaged / conflict / untracked（决定默认动作与徽标语义） */
	section: 'staged' | 'unstaged' | 'conflict' | 'untracked';
	/** 行操作（由组组件按 rootKey 装配） */
	actions: ScmRowActions;
	/** 是否在文件名后展示目录文本（列表模式 true；树模式目录已在上级行展示，传 false） */
	showDir?: boolean;
};

/**
 * SCM 变更行（各分区共用，布局同源码管理视图）：
 * 文件图标 + 文件名（列表模式附目录次级文本）+ 行尾内联操作 + 右端状态徽标；
 * 点击行 = 打开 HEAD diff（只读对比视图），右键「打开文件」才进普通编辑。
 */
export function ScmChangeRow({ rel, xy, section, actions, showDir = true }: Props) {
	const { t } = useI18n();
	const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
	const fileName = rel.replace(/\\/g, '/').split('/').pop() ?? rel;
	// 徽标字母：冲突恒 U；untracked（??）恒 U；其余取 XY 末位有效字符
	const badge = xy.startsWith('??') || section === 'conflict' ? 'U' : xy.replace(/\./g, '').slice(-1) || 'M';

	/** 右键菜单项（按分区与状态裁剪） */
	const buildMenu = useCallback((): ScmMenuItem[] => {
		const items: ScmMenuItem[] = [
			{ key: 'openFile', label: t('scm.ctx.openFile'), onClick: () => actions.openFile(rel) },
			{ key: 'openChange', label: t('scm.ctx.openChange'), onClick: () => actions.openChange(rel) },
		];
		// 未暂存/未跟踪分区提供暂存入口（未跟踪恒可暂存）
		if ((section === 'unstaged' && !xy.startsWith('??')) || section === 'untracked') {
			items.push({ key: 'stage', label: t('scm.ctx.stage'), onClick: () => actions.stage(rel) });
		}
		if (section === 'staged') {
			items.push({ key: 'unstage', label: t('scm.ctx.unstage'), onClick: () => actions.unstage(rel) });
		}
		if (section === 'unstaged' || section === 'conflict' || section === 'untracked') {
			items.push({ key: 'discard', label: t('scm.ctx.discard'), onClick: () => actions.discard(rel), danger: true });
		}
		// info 冲突分区提供合并编辑器入口（三栏隔离模型解决冲突，替代手工改标记）
		if (section === 'conflict' && actions.openMergeEditor) {
			items.push({
				key: 'openMergeEditor',
				label: t('scm.openMergeEditor'),
				onClick: () => actions.openMergeEditor?.(rel),
			});
		}
		items.push(
			{ key: 'copyPath', label: t('scm.ctx.copyPath'), onClick: () => actions.copyPath(rel) },
			{ key: 'reveal', label: t('explorer.ctx.revealInExplorer'), onClick: () => actions.reveal(rel) },
		);
		return items;
	}, [section, xy, rel, actions, t]);

	return (
		<div
			className={`ref-scm-row ${section === 'conflict' ? 'ref-scm-row--conflict' : ''} ${showDir ? '' : 'ref-scm-row--no-dir'}`}
			// info 点击行打开 HEAD diff（只读对比；打开普通文件经右键菜单）
			// info 键盘可达：Enter/Space 等价点击（Space 阻止滚动默认行为）
			role="button"
			tabIndex={0}
			aria-label={rel}
			onClick={() => actions.openChange(rel)}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					actions.openChange(rel);
				}
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				e.stopPropagation();
				setMenu({ x: e.clientX, y: e.clientY });
			}}
			title={rel}
		>
			<FileTypeIcon fileName={fileName} isDirectory={false} />
			<span className="ref-scm-name">{fileName}</span>
			{showDir ? (
				<span className="ref-scm-dir">{rel.replace(/\\/g, '/').split('/').slice(0, -1).join('/')}</span>
			) : null}
			{/* 行内操作（hover/focus 显示，同源码管理视图 inline actions）：打开更改 + 暂存/取消暂存 + 丢弃 */}
			<button
				type="button"
				className="ref-scm-inline-btn"
				title={t('scm.ctx.openChange')}
				onClick={(e) => {
					e.stopPropagation();
					actions.openChange(rel);
				}}
			>
				↔
			</button>
			{/* 未暂存分区内未跟踪行不显示内联暂存（避免歧义）；未跟踪分区恒显示暂存入口 */}
			{(section === 'unstaged' && !xy.startsWith('??')) || section === 'untracked' ? (
				<button
					type="button"
					className="ref-scm-inline-btn"
					title={t('scm.ctx.stage')}
					onClick={(e) => {
						e.stopPropagation();
						actions.stage(rel);
					}}
				>
					+
				</button>
			) : null}
			{section === 'staged' ? (
				<button
					type="button"
					className="ref-scm-inline-btn"
					title={t('scm.ctx.unstage')}
					onClick={(e) => {
						e.stopPropagation();
						actions.unstage(rel);
					}}
				>
					−
				</button>
			) : null}
			{section !== 'staged' ? (
				<button
					type="button"
					className="ref-scm-inline-btn ref-scm-inline-btn--danger"
					title={t('scm.ctx.discard')}
					onClick={(e) => {
						e.stopPropagation();
						actions.discard(rel);
					}}
				>
					↺
				</button>
			) : null}
			<span className={`ref-scm-badge ${statusBadgeClass(xy.startsWith('??') ? '??' : xy)}`}>{badge}</span>
			{menu ? (
				<ScmContextMenu x={menu.x} y={menu.y} items={buildMenu()} onClose={() => setMenu(null)} />
			) : null}
		</div>
	);
}
