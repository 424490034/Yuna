import type { Terminal } from '@xterm/xterm';
import type { TerminalAppSettings } from '../terminalShared/terminalSettings';
import {
	isTerminalAlternateScreen,
	playAudibleTerminalBell,
	prepareTerminalPasteText,
} from '../terminalShared/terminalRuntime';

// 右键菜单运行时控制桥接结构（复制 / 粘贴 / 全选 / 选区判断；可选能力未接线时缺失）
export type PtyTerminalControls = {
	copySelection(): Promise<boolean>;
	pasteFromClipboard(): Promise<boolean>;
	selectAll(): void;
	hasSelection(): boolean;
	/** 清屏（VS Code: workbench.action.terminal.clear） */
	clear?(): void;
	/** 运行选中文本（VS Code: workbench.action.terminal.runSelectedText） */
	runSelectedText?(): Promise<void>;
	/** 打开终端查找（VS Code: workbench.action.terminal.find） */
	openFind?(): void;
};

// 输入装配依赖：终端、壳、设置读取器、多行确认与右键菜单回调
export type PtyTerminalInputDeps = {
	el: HTMLElement;
	term: Terminal;
	shell: NonNullable<Window['yunaShell']>;
	getSettings(): TerminalAppSettings;
	confirmMultilinePaste(preview: string): Promise<boolean>;
	openContextMenu(x: number, y: number): void;
	pasteText(text: string): Promise<boolean>;
	pasteFromClipboard(): Promise<boolean>;
};

// 剪贴板能力工厂：粘贴 / 复制 / 全选，供右键菜单与快捷键分发复用
export function createPtyTerminalClipboard(
	deps: Pick<PtyTerminalInputDeps, 'term' | 'shell' | 'getSettings' | 'confirmMultilinePaste'>
): {
	pasteText(text: string): Promise<boolean>;
	pasteFromClipboard(): Promise<boolean>;
	copySelection(): Promise<boolean>;
	selectAll(): void;
	hasSelection(): boolean;
} {
	const { term, shell, getSettings, confirmMultilinePaste } = deps;

	// 粘贴文本：经换行归一化 / 多行确认 / 白名单裁剪后写入终端
	const pasteText = async (text: string): Promise<boolean> => {
		const next = await prepareTerminalPasteText(
			text,
			getSettings(),
			isTerminalAlternateScreen(term),
			confirmMultilinePaste
		);
		if (!next) {
			return false;
		}
		term.paste(next);
		return true;
	};

	// 从剪贴板读取并粘贴
	const pasteFromClipboard = async (): Promise<boolean> => {
		try {
			const raw = await shell.invoke('clipboard:readText');
			const text = typeof raw === 'string' ? raw : '';
			if (!text) {
				return false;
			}
			return pasteText(text);
		} catch {
			return false;
		}
	};

	// 复制当前选中内容到剪贴板
	const copySelection = async (): Promise<boolean> => {
		const selection = term.getSelection();
		if (!selection) {
			return false;
		}
		try {
			await shell.invoke('clipboard:writeText', selection);
			return true;
		} catch {
			return false;
		}
	};

	// 全选终端内容
	const selectAll = (): void => {
		term.selectAll();
	};

	// 当前是否存在选中内容
	const hasSelection = (): boolean => term.hasSelection();

	return { pasteText, pasteFromClipboard, copySelection, selectAll, hasSelection };
}

// 输入事件装配：复制即选 / 响铃 / 右键 / 中键 / 捕获阶段粘贴，返回卸载函数
export function wirePtyTerminalInput(deps: PtyTerminalInputDeps): () => void {
	const { el, term, shell, getSettings, openContextMenu, pasteText, pasteFromClipboard } = deps;

	// 复制即选：选区变化后按设置自动写入剪贴板
	const selectionDisposer = term.onSelectionChange(() => {
		if (!getSettings().copyOnSelect || !term.hasSelection()) {
			return;
		}
		const selected = term.getSelection();
		if (selected) {
			void shell.invoke('clipboard:writeText', selected).catch(() => {
				/* ignore */
			});
		}
	});

	// 响铃处理：visual 加闪烁类，audible 播放提示音
	const bellDisposer = term.onBell(() => {
		const bell = getSettings().bell;
		if (bell === 'visual') {
			el.classList.add('pty-term-root--bell');
			window.setTimeout(() => el.classList.remove('pty-term-root--bell'), 160);
			return;
		}
		if (bell === 'audible') {
			playAudibleTerminalBell();
		}
	});

	// 右键行为：off 忽略；menu 打开终端内菜单；clipboard 有选区复制否则粘贴
	const onContextMenu = (event: MouseEvent) => {
		const action = getSettings().rightClickAction;
		if (action === 'off') {
			return;
		}
		event.preventDefault();
		if (action === 'menu') {
			openContextMenu(event.clientX, event.clientY);
			return;
		}
		if (action === 'clipboard' && term.hasSelection()) {
			const selected = term.getSelection();
			if (selected) {
				void shell.invoke('clipboard:writeText', selected).catch(() => {
					/* ignore */
				});
			}
			return;
		}
		void shell
			.invoke('clipboard:readText')
			.then((raw) => {
				const text = typeof raw === 'string' ? raw : '';
				if (text) {
					term.paste(text);
				}
			})
			.catch(() => {
				/* ignore */
			});
	};

	// 中键粘贴：仅当设置允许且为中键点击时生效
	const onAuxClick = (event: MouseEvent) => {
		if (event.button !== 1 || !getSettings().pasteOnMiddleClick) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		void pasteFromClipboard();
	};

	// 捕获阶段粘贴：拦截系统粘贴并按设置写入终端
	const onPasteCapture = (event: ClipboardEvent) => {
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (!text) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		void pasteText(text);
	};

	el.addEventListener('contextmenu', onContextMenu);
	el.addEventListener('auxclick', onAuxClick);
	el.addEventListener('paste', onPasteCapture, true);

	// 卸载时按注册顺序反注册选择 / 响铃 / 三类事件监听
	return () => {
		selectionDisposer.dispose();
		bellDisposer.dispose();
		el.removeEventListener('contextmenu', onContextMenu);
		el.removeEventListener('auxclick', onAuxClick);
		el.removeEventListener('paste', onPasteCapture, true);
	};
}

// 运行选中文本能力（VS Code: workbench.action.terminal.runSelectedText / TerminalInstance.runSelectedText）
// write 为会话写通道（term:sessionWrite 封装），由引擎装配时注入；无活动会话时写入失败即静默忽略（1:1）
export function createPtyTerminalRunSelectedText(deps: {
	term: Terminal;
	write: (data: string) => Promise<void> | void;
}): () => Promise<void> {
	const { term, write } = deps;
	return async () => {
		// VS Code 先聚焦终端再执行
		term.focus();
		const selection = term.getSelection();
		if (!selection) {
			// 无选区：提交当前输入行（回车）
			try {
				await write('\r');
			} catch {
				/* ignore */
			}
			return;
		}
		// 有选区：按行逐条发送并执行（每行紧跟回车）；尾随空行不发送，避免多执行一次空命令
		const lines = selection.split(/\r?\n/);
		while (lines.length > 0 && lines[lines.length - 1] === '') {
			lines.pop();
		}
		for (const line of lines) {
			try {
				await write(`${line}\r`);
			} catch {
				/* ignore */
			}
		}
		term.clearSelection();
	};
}
