/**
 * ScmCommitInput 测试：以伪 Monaco 编辑器验证渲染、内容回传、快捷键、历史导航与高度夹取。
 */

import { act, render, screen } from '@testing-library/react';
import * as monacoModule from 'monaco-editor';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ScmCommitInput, type ScmCommitInputProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmCommitInput';

/** 伪键盘事件 */
interface FakeKeyEvent {
	/** 键码 */
	keyCode: number;
	/** Ctrl 是否按下 */
	ctrlKey: boolean;
	/** Shift 是否按下 */
	shiftKey: boolean;
	/** Alt 是否按下 */
	altKey: boolean;
	/** Meta 是否按下 */
	metaKey: boolean;
	/** 阻止默认行为 */
	preventDefault: jest.Mock;
}

/** 伪文本模型 */
interface FakeModel {
	/** 读取内容 */
	getValue: () => string;
	/** 读取行数 */
	getLineCount: () => number;
	/** 写入内容并触发变更 */
	setValue: (next: string) => void;
}

/** 伪编辑器 */
interface FakeEditor {
	/** 最近一次选项 */
	options: Record<string, unknown>;
	/** 是否已销毁 */
	disposed: boolean;
	/** 内容变更处理器 */
	contentHandlers: Array<() => void>;
	/** 键盘处理器 */
	keyHandlers: Array<(event: FakeKeyEvent) => void>;
	/** 已注册命令 */
	commands: Array<{ keybinding: number; handler: () => void }>;
	/** 布局调用 */
	layout: jest.Mock;
	/** 销毁调用 */
	dispose: jest.Mock;
	/** 选项更新调用 */
	updateOptions: jest.Mock;
	/** 注册命令 */
	addCommand: jest.Mock;
	/** 内容变更订阅 */
	onDidChangeModelContent: jest.Mock;
	/** 内容高度变更订阅 */
	onDidContentSizeChange: jest.Mock;
	/** 键盘订阅 */
	onKeyDown: jest.Mock;
	/** 读取模型 */
	getModel: () => FakeModel;
	/** 读取内容 */
	getValue: () => string;
	/** 写入内容 */
	setValue: (next: string) => void;
	/** 读取光标位置 */
	getPosition: () => { lineNumber: number; column: number } | null;
	/** 读取选区 */
	getSelection: () => { isEmpty: () => boolean } | null;
	/** 触发内容变更 */
	fireContentChange: () => void;
	/** 触发键盘事件 */
	fireKeyDown: (event: Partial<FakeKeyEvent>) => void;
	/** 设置光标行 */
	setPosition: (lineNumber: number) => void;
	/** 设置选区状态 */
	setSelection: (empty: boolean) => void;
}

/** 伪 Monaco 命名空间 */
interface FakeMonaco {
	/** 伪模块状态 */
	__fake: {
		/** 创建的编辑器 */
		editors: FakeEditor[];
		/** 创建选项 */
		createOptions: Array<Record<string, unknown>>;
	};
	/** 修饰键 */
	KeyMod: { CtrlCmd: number; Alt: number };
	/** 键码 */
	KeyCode: { Enter: number; UpArrow: number; DownArrow: number; Escape: number };
}

jest.mock('monaco-editor', () => {
	// 已创建编辑器
	const editors: unknown[] = [];
	// 已创建编辑器的选项
	const createOptions: Array<Record<string, unknown>> = [];

	/** 构造伪编辑器（内容变更与键盘事件可手动触发） */
	function makeEditor(initialValue: string) {
		// 当前内容
		let content = initialValue;
		// 内容变更处理器
		const contentHandlers: Array<() => void> = [];
		// 键盘处理器
		const keyHandlers: Array<(event: Record<string, unknown>) => void> = [];
		// 已注册命令
		const commands: Array<{ keybinding: number; handler: () => void }> = [];
		// 光标行
		let position = { lineNumber: 1, column: 1 };
		// 选区是否为空
		let selectionEmpty = true;
		// 伪模型
		const model = {
			getValue: () => content,
			getLineCount: () => content.split('\n').length,
			setValue: (next: string) => {
				content = next;
				contentHandlers.slice().forEach((handler) => handler());
			},
		};
		// 伪编辑器实例
		const editor = {
			options: {} as Record<string, unknown>,
			disposed: false,
			model,
			contentHandlers,
			keyHandlers,
			commands,
			layout: jest.fn(),
			dispose: jest.fn(() => {
				editor.disposed = true;
			}),
			updateOptions: jest.fn((next: Record<string, unknown>) => {
				Object.assign(editor.options, next);
			}),
			addCommand: jest.fn((keybinding: number, handler: () => void) => {
				commands.push({ keybinding, handler });
				return `cmd-${commands.length}`;
			}),
			onDidChangeModelContent: jest.fn((handler: () => void) => {
				contentHandlers.push(handler);
				return {
					dispose: jest.fn(() => {
						const index = contentHandlers.indexOf(handler);
						if (index >= 0) {
							contentHandlers.splice(index, 1);
						}
					}),
				};
			}),
			onDidContentSizeChange: jest.fn(() => ({ dispose: jest.fn() })),
			onKeyDown: jest.fn((handler: (event: Record<string, unknown>) => void) => {
				keyHandlers.push(handler);
				return {
					dispose: jest.fn(() => {
						const index = keyHandlers.indexOf(handler);
						if (index >= 0) {
							keyHandlers.splice(index, 1);
						}
					}),
				};
			}),
			getModel: () => model,
			getValue: () => content,
			setValue: (next: string) => model.setValue(next),
			getPosition: () => position,
			getSelection: () => ({ isEmpty: () => selectionEmpty }),
			fireContentChange: () => contentHandlers.slice().forEach((handler) => handler()),
			fireKeyDown: (event: Record<string, unknown>) => {
				const full = {
					keyCode: 0,
					ctrlKey: false,
					shiftKey: false,
					altKey: false,
					metaKey: false,
					preventDefault: jest.fn(),
					...event,
				};
				keyHandlers.slice().forEach((handler) => handler(full));
			},
			setPosition: (lineNumber: number) => {
				position = { lineNumber, column: 1 };
			},
			setSelection: (empty: boolean) => {
				selectionEmpty = empty;
			},
		};
		return editor;
	}

	return {
		__fake: { editors, createOptions },
		KeyMod: { CtrlCmd: 2048, Alt: 512 },
		KeyCode: { Enter: 3, UpArrow: 1, DownArrow: 2, Escape: 9 },
		editor: {
			create: jest.fn((_host: HTMLElement, options: Record<string, unknown>) => {
				createOptions.push(options);
				const editor = makeEditor(String(options.value ?? ''));
				editors.push(editor);
				return editor;
			}),
		},
	};
}, { virtual: true });

// info 服务图终态守卫：测试环境伪 Monaco 立即放行（真实链路见 monacoServiceGraphReady）
jest.mock('../../../../extensions/monacoServiceGraphReady', () => ({
	ensureMonacoServiceGraphReady: async () => true,
	subscribeMonacoServiceGraphReady: (onReady: (ok: boolean) => void) => {
		onReady(true);
		return () => undefined;
	},
}));

/** 伪 Monaco 访问入口 */
const fakeMonaco = monacoModule as unknown as FakeMonaco;

/** 渲染组件并返回属性与伪编辑器（等待服务图守卫放行后再取编辑器实例） */
async function renderInput(overrides: Partial<ScmCommitInputProps> = {}) {
	// 输入变化回调
	const onChange = jest.fn();
	// 提交回调
	const onCommit = jest.fn();
	// 组件属性
	const props: ScmCommitInputProps = {
		value: '',
		onChange,
		onCommit,
		branch: 'main',
		disabled: false,
		busy: false,
		...overrides,
	};
	// 渲染结果
	const result = render(
		<I18nProvider>
			<ScmCommitInput {...props} />
		</I18nProvider>,
	);
	// info 守卫放行 + 编辑器创建均为异步链：以挂载前数量为基线，等待本实例的编辑器就绪
	const baseline = fakeMonaco.__fake.editors.length;
	await act(async () => {
		const deadline = Date.now() + 2000;
		while (fakeMonaco.__fake.editors.length <= baseline && Date.now() < deadline) {
			// info 让出事件循环（守卫 promise 链在微任务中落地 setState）
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	});
	// info 返回本次挂载新建的编辑器（列表可能已有先前实例）
	const editor = fakeMonaco.__fake.editors[baseline] as FakeEditor | undefined;
	if (!editor) {
		throw new Error('编辑器尚未创建');
	}
	return { ...result, props, onChange, onCommit, editor };
}

describe('ScmCommitInput', () => {
	beforeEach(() => {
		fakeMonaco.__fake.editors.length = 0;
		fakeMonaco.__fake.createOptions.length = 0;
	});

	it('空值时渲染编辑器宿主与占位，生成按钮仅在传入 onGenerate 时出现', async () => {
		const first = await renderInput();
		expect(document.querySelector('.ref-scmv-input-row')).not.toBeNull();
		expect(document.querySelector('.ref-scmv-input')).not.toBeNull();
		const options = fakeMonaco.__fake.createOptions[0] ?? {};
		expect(String(options.placeholder ?? '')).not.toBe('');
		expect(String(options.ariaLabel ?? '')).not.toBe('');
		// info 关闭富文本悬浮与链接，保留右键菜单
		expect(options.hover).toEqual({ enabled: false });
		expect(options.links).toBe(false);
		expect(options.contextmenu).toBe(true);
		expect(screen.queryByRole('button', { name: '生成提交信息' })).toBeNull();
		first.unmount();

		await renderInput({ onGenerate: jest.fn() });
		expect(screen.getByRole('button', { name: '生成提交信息' })).toBeInTheDocument();
	});

	it('编辑器内容变化时回传 onChange', async () => {
		const { editor, onChange } = await renderInput();
		act(() => {
			editor.setValue('feat: 新增提交输入框');
		});
		expect(onChange).toHaveBeenCalledWith('feat: 新增提交输入框');
	});

	it('Ctrl/Cmd+Enter 触发 onCommit', async () => {
		const { editor, onCommit } = await renderInput();
		const keybinding = fakeMonaco.KeyMod.CtrlCmd | fakeMonaco.KeyCode.Enter;
		const command = editor.commands.find((item) => item.keybinding === keybinding);
		expect(command).toBeDefined();
		command?.handler();
		expect(onCommit).toHaveBeenCalledTimes(1);
	});

	it('无校验时 Escape 清空内容，有校验时仅清除校验', async () => {
		const onClearValidation = jest.fn();
		const withValidation = await renderInput({
			value: 'abc',
			validation: { severity: 'error', message: '不可提交' },
			onClearValidation,
		});
		act(() => {
			withValidation.editor.fireKeyDown({ keyCode: fakeMonaco.KeyCode.Escape });
		});
		expect(onClearValidation).toHaveBeenCalledTimes(1);
		expect(withValidation.onChange).not.toHaveBeenCalled();
		withValidation.unmount();

		const plain = await renderInput({ value: 'abc' });
		act(() => {
			plain.editor.fireKeyDown({ keyCode: fakeMonaco.KeyCode.Escape });
		});
		expect(plain.onChange).toHaveBeenCalledWith('');
	});

	it('Alt+ArrowUp/Down 触发历史浏览回调', async () => {
		const onHistoryPrevious = jest.fn();
		const onHistoryNext = jest.fn();
		const { editor } = await renderInput({ onHistoryPrevious, onHistoryNext });
		act(() => {
			editor.fireKeyDown({ keyCode: fakeMonaco.KeyCode.UpArrow, altKey: true });
			editor.fireKeyDown({ keyCode: fakeMonaco.KeyCode.DownArrow, altKey: true });
		});
		expect(onHistoryPrevious).toHaveBeenCalledTimes(1);
		expect(onHistoryNext).toHaveBeenCalledTimes(1);
	});

	it('高度按行数夹在最小与最大行数之间', async () => {
		const { editor } = await renderInput({ value: '提交信息', fontSize: 10, minLineCount: 1, maxLineCount: 10 });
		const host = document.querySelector('.ref-scmv-input') as HTMLElement;
		const lineHeight = Math.round(10 * 1.5);
		expect(host.style.height).toBe(`${lineHeight + 4}px`);
		expect(editor.layout).toHaveBeenLastCalledWith(expect.objectContaining({ height: lineHeight + 4 }));

		act(() => {
			editor.setValue(Array.from({ length: 20 }, (_, index) => `line ${index}`).join('\n'));
		});
		expect(host.style.height).toBe(`${10 * lineHeight + 4}px`);
		expect(editor.layout).toHaveBeenLastCalledWith(expect.objectContaining({ height: 10 * lineHeight + 4 }));
	});

	it('编辑器字体取自主题界面字体令牌', async () => {
		document.documentElement.style.setProperty('--void-ui-font-family', 'Test UI Sans');
		try {
			await renderInput();
			expect(fakeMonaco.__fake.createOptions[0]?.fontFamily).toBe('Test UI Sans');
		} finally {
			document.documentElement.style.removeProperty('--void-ui-font-family');
		}
	});

	it('卸载时销毁编辑器并清理监听', async () => {
		const { editor, unmount } = await renderInput();
		unmount();
		expect(editor.dispose).toHaveBeenCalledTimes(1);
		expect(editor.contentHandlers).toHaveLength(0);
		expect(editor.keyHandlers).toHaveLength(0);
	});
});
