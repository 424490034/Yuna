/**
 * ExplorerOpenEditors — 资源管理器顶部「已打开的编辑器」分节：
 * 只读展示当前打开的标签（图标 + 名称 + 所在目录），点击激活、悬停显示关闭按钮。
 */

import { memo, useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerFileIcon } from '../fileIcons';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import type { EditorTab } from '../../components/editor/EditorTabBar';

/** 分节容器（与工作区分节视觉一致，边框走主题令牌） */
const Section = styled.section`
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
`;

/** 分节标题行（22px，可点击折叠） */
const SectionHeader = styled.button`
	display: flex;
	align-items: center;
	width: 100%;
	height: 22px;
	padding: 0 8px 0 4px;
	border: none;
	background: transparent;
	color: var(--void-fg-2);
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	cursor: pointer;
	text-align: left;
	&:hover {
		color: var(--void-fg-1);
	}
`;

/** 标题文本（占满剩余宽度） */
const HeaderTitle = styled.span`
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 标签行（22px，与树行一致） */
const EditorRow = styled.div<{ $active: boolean }>`
	display: flex;
	align-items: center;
	height: 22px;
	padding: 0 8px 0 20px;
	cursor: pointer;
	color: var(--void-fg-1);
	background: ${(p) => (p.$active ? 'var(--void-accent-soft, rgba(64, 140, 255, 0.16))' : 'transparent')};
	&:hover {
		background: var(--surface-tint-soft, rgba(127, 127, 127, 0.1));
	}
`;

/** 名称（主文本，超长省略） */
const RowName = styled.span`
	flex: 0 1 auto;
	max-width: 60%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 13px;
`;

/** 路径描述（次要文本，弱化色） */
const RowPath = styled.span`
	flex: 1 1 auto;
	min-width: 0;
	margin-left: 6px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11px;
	color: var(--void-fg-3);
`;

/** 图标槽（16px，与树行图标尺寸一致） */
const IconSlot = styled.span`
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	width: 16px;
	margin-right: 6px;
`;

/** 悬停关闭按钮 */
const CloseButton = styled.button`
	display: none;
	align-items: center;
	justify-content: center;
	width: 18px;
	height: 18px;
	margin-left: 4px;
	padding: 0;
	border: none;
	border-radius: 4px;
	background: transparent;
	color: var(--void-fg-2);
	cursor: pointer;
	${EditorRow}:hover & {
		display: inline-flex;
	}
	&:hover {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
`;

/** 空态提示 */
const EmptyHint = styled.div`
	padding: 2px 8px 6px 20px;
	font-size: 12px;
	color: var(--void-fg-3);
`;

/** 组件 props */
export type ExplorerOpenEditorsProps = {
	/** 当前打开标签（渲染数据源） */
	tabs: EditorTab[];
	/** 活动标签 id */
	activeTabId: string | null;
	/** 点击行激活标签 */
	onActivate: (tabId: string) => void;
	/** 关闭标签 */
	onClose: (tabId: string) => void;
};

/** 取路径最后一段 */
function baseNameOf(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	return segs[segs.length - 1] ?? path;
}

/** 取路径所在目录 */
function dirNameOf(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	segs.pop();
	return segs.join('/');
}

/**
 * 已打开的编辑器分节。
 * @param p 标签数据与激活/关闭回调
 */
export const ExplorerOpenEditors = memo(function ExplorerOpenEditors(p: ExplorerOpenEditorsProps) {
	const { t } = useI18n();
	/** 分节展开态（本地状态；默认展开，与编辑器资源管理器一致） */
	const [expanded, setExpanded] = useState(true);
	/** 标签行数据（名称/目录预计算，避免渲染期重复拆分） */
	const rows = useMemo(
		() =>
			p.tabs.map((tab) => ({
				tab,
				name: tab.displayName ?? baseNameOf(tab.filePath),
				dir: dirNameOf(tab.filePath),
			})),
		[p.tabs],
	);
	/** 切换分节折叠 */
	const toggleExpanded = useCallback(() => setExpanded((v) => !v), []);
	return (
		<Section aria-label={t('explorer.openEditorsSection')}>
			<SectionHeader type="button" onClick={toggleExpanded} aria-expanded={expanded}>
				<ExplorerCodicon code={expanded ? CodiconCode.chevronDown : CodiconCode.chevronRight} />
				<HeaderTitle>{t('explorer.openEditorsSection')}</HeaderTitle>
			</SectionHeader>
			{expanded ? (
				rows.length === 0 ? (
					<EmptyHint>{t('explorer.openEditorsEmpty')}</EmptyHint>
				) : (
					rows.map(({ tab, name, dir }) => (
						<EditorRow
							key={tab.id}
							$active={tab.id === p.activeTabId}
							role="button"
							tabIndex={0}
							onClick={() => p.onActivate(tab.id)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									p.onActivate(tab.id);
								}
							}}
						>
							<IconSlot>
								<ExplorerFileIcon fileName={name} isDirectory={false} expanded={false} />
							</IconSlot>
							<RowName title={tab.filePath}>{name}</RowName>
							<RowPath title={tab.filePath}>{dir}</RowPath>
							{tab.dirty ? <span aria-label={t('common.save')}>●</span> : null}
							<CloseButton
								type="button"
								aria-label={t('common.close')}
								onClick={(e) => {
									e.stopPropagation();
									p.onClose(tab.id);
								}}
							>
								<ExplorerCodicon code={CodiconCode.close} />
							</CloseButton>
						</EditorRow>
					))
				)
			) : null}
		</Section>
	);
});
