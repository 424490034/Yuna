import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../i18n';
import type { DirEntry, ExplorerClipboardState } from './explorerTypes';

export type ExplorerMenuState = {
	x: number;
	y: number;
	/** 右键条目；null 表示树空白区（根级菜单） */
	ent: DirEntry | null;
};

type Props = {
	menu: ExplorerMenuState;
	menuRef: React.RefObject<HTMLDivElement | null>;
	clipboard: ExplorerClipboardState;
	rootKey?: string;
	/** 当前条目能否在浏览器中打开（扩展名判定由本体计算） */
	canOpenInBrowser: boolean;
	/** 菜单项动作（由本体接线后传入，菜单只负责渲染） */
	runner: {
		openToSide: () => void;
		openInBrowser: () => void;
		openWithDefault: () => void;
		revealInOs: () => void;
		openInTerminal: () => void;
		openInExternalEditor: () => void;
		createFile: () => void;
		createFolder: () => void;
		findInFolder: () => void;
		addToChat: () => void;
		addToNewChat: () => void;
		cut: () => void;
		copy: () => void;
		paste: () => void;
		copyPath: () => void;
		copyRelativePath: () => void;
		rename: () => void;
		trash: () => void;
		deletePermanent: () => void;
	};
	/** 视口钳制定位样式（本体按菜单实测尺寸计算） */
	style?: React.CSSProperties;
};

/**
 * 资源管理器右键菜单（主树与参考树共用，操作项完全一致；分组与 VS Code 一致）。
 * 菜单打开期间按住 Alt 时「删除」切换为「永久删除」（与 VS Code alt+click 语义一致）。
 */
export function ExplorerContextMenu({ menu, menuRef, clipboard, rootKey, canOpenInBrowser, runner, style }: Props) {
	const { t } = useI18n();
	// Alt 按住状态：菜单打开期间监听 keydown/keyup 切换删除项文案
	const [altHeld, setAltHeld] = useState(false);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => setAltHeld(e.altKey);
		window.addEventListener('keydown', onKey);
		window.addEventListener('keyup', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('keyup', onKey);
		};
	}, []);

	const ent = menu.ent;
	const isFile = ent != null && !ent.isDirectory;
	const isDir = ent != null && ent.isDirectory;
	// info 粘贴可用性：剪贴板非空且同根（跨根粘贴禁用）
	const canPaste =
		clipboard != null && clipboard.items.length > 0 && clipboard.rootKey === (rootKey ?? 'main');

	const item = (
		key: string,
		label: string,
		onClick: (e: ReactMouseEvent) => void,
		opts?: { disabled?: boolean; danger?: boolean }
	) => (
		<button
			key={key}
			type="button"
			role="menuitem"
			className={`ref-explorer-ctx-item ${opts?.disabled ? 'is-disabled' : ''} ${opts?.danger ? 'ref-explorer-ctx-item--danger' : ''}`}
			disabled={opts?.disabled}
			onClick={opts?.disabled ? undefined : onClick}
		>
			{label}
		</button>
	);
	const divider = (key: string) => <div key={key} className="ref-explorer-ctx-divider" role="separator" />;

	const nodes: React.ReactNode[] = [];
	// navigation 组：新建（目录行与空白区）
	if (!isFile) {
		nodes.push(item('nf', t('explorer.ctx.newFile'), runner.createFile));
		nodes.push(item('nd', t('explorer.ctx.newFolder'), runner.createFolder));
	}
	if (isFile) {
		nodes.push(item('os', t('explorer.ctx.openToSide'), runner.openToSide));
		nodes.push(item('ob', t('explorer.ctx.openInBrowser'), runner.openInBrowser, { disabled: !canOpenInBrowser }));
		nodes.push(item('ow', t('explorer.ctx.openWith'), runner.openWithDefault));
	}
	nodes.push(item('rv', t('explorer.ctx.revealInExplorer'), runner.revealInOs));
	nodes.push(item('ot', t('explorer.ctx.openInTerminal'), runner.openInTerminal));
	nodes.push(item('oe', t('explorer.ctx.openInExternalEditor'), runner.openInExternalEditor));
	nodes.push(divider('d1'));
	// 4_search：目录行
	if (isDir) {
		nodes.push(item('ff', t('explorer.ctx.findInFolder'), runner.findInFolder));
	}
	// 5_chat 组
	nodes.push(
		item('ac', t(isDir ? 'explorer.ctx.addToChatFolder' : 'explorer.ctx.addToChat'), runner.addToChat)
	);
	nodes.push(
		item(
			'anc',
			t(isDir ? 'explorer.ctx.addToNewChatFolder' : 'explorer.ctx.addToNewChat'),
			runner.addToNewChat
		)
	);
	nodes.push(divider('d2'));
	// 6_cutcopypaste + copypath 组
	nodes.push(item('cut', t('explorer.ctx.cut'), runner.cut, { disabled: !ent }));
	nodes.push(item('copy', t('explorer.ctx.copy'), runner.copy, { disabled: !ent }));
	nodes.push(item('paste', t('explorer.ctx.paste'), runner.paste, { disabled: !canPaste }));
	nodes.push(item('cp', t('explorer.ctx.copyPath'), runner.copyPath));
	nodes.push(item('crp', t('explorer.ctx.copyRelPath'), runner.copyRelativePath));
	nodes.push(divider('d3'));
	// 7_modification 组
	if (ent) {
		nodes.push(item('rn', t('explorer.ctx.rename'), runner.rename));
	}
	nodes.push(
		altHeld
			? item('del', t('explorer.ctx.deletePermanently'), runner.deletePermanent, { danger: true })
			: item('del', t('explorer.ctx.delete'), runner.trash, { danger: true })
	);

	return (
		<div
			ref={menuRef}
			className="ref-explorer-ctx-menu"
			role="menu"
			style={style}
			onMouseDown={(e) => e.stopPropagation()}
		>
			{nodes}
		</div>
	);
}
