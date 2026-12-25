import './monacoEnvironment';
// info 恢复官方 monaco 的 81 种基础语言（Monarch）注册：裸包名 monaco-editor 已 alias 到
// info @codingame/monaco-vscode-editor-api（该包不含 basic-languages），故按官方入口显式接入；
// info 构建期由 vite 插件 createMonacoBasicLanguagesPlugin 把其中的官方核心相对导入改写为 alias 目标，
// info 保证语言注册落在 IDE 编辑器同一个 monaco 实例上
import 'monaco-editor/esm/vs/basic-languages/monaco.contribution';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { buildVoidThemeData, resolveEditorThemeForAppearance } from './editorThemeData';
import type { AppAppearanceSettings } from './appearanceSettings';
import { setMonacoRuntime } from './monacoRuntime';
import {
	readInitialWindowThemeSnapshot,
	readWindowThemeSearchString,
} from './initialWindowTheme';

/** Monaco loader 幂等守卫挂载的全局键 */
type MonacoLoaderGlobal = typeof globalThis & {
	/** 是否已完成一次 loader.config */
	__yunaMonacoLoaderConfigured?: boolean;
};

/** 待服务图就绪后应用的外观设置 */
type PendingEditorAppearance = {
	/** 外观设置 */
	appearance: AppAppearanceSettings;
	/** 当前明暗方案 */
	scheme: 'light' | 'dark';
};

/* 重复加载本模块时只向 @monaco-editor/react 配置一次 loader */
const monacoLoaderGlobal = globalThis as MonacoLoaderGlobal;
if (!monacoLoaderGlobal.__yunaMonacoLoaderConfigured) {
	loader.config({ monaco });
	monacoLoaderGlobal.__yunaMonacoLoaderConfigured = true;
}

/** Monaco 运行时是否已激活（只有官方服务图完成后才注册，避免提前冻结服务集合） */
let monacoRuntimeActivated = false;

/** 服务图激活任务是否已发起（模块可被重复求值，只允许排队一次） */
let monacoRuntimeActivationQueued = false;

/** 服务图就绪前收到的外观设置（激活时补应用，保证主题与当前外观一致） */
let pendingEditorAppearance: PendingEditorAppearance | null = null;

/** 导出 monaco 实例（调试探针与跨模块复用；与 loader.config 同一实例） */
export { monaco };

/** TS/JS 语言智能是否已初始化（延迟到编辑器挂载前执行，避免模块加载期启动 worker） */
let tsDefaultsInitialized = false;

/**
 * Monaco 侧 TypeScript 命名空间（接入扩展宿主后编辑器 API 不再提供该命名空间）。
 * 仅在未启用扩展宿主（官方 monaco 子路径导入场景）时存在，故以可选形态读取。
 */
type MonacoTypescriptNamespace = {
	/** TS 默认配置 */
	typescriptDefaults: {
		setCompilerOptions(options: Record<string, unknown>): void;
		setDiagnosticsOptions(options: Record<string, unknown>): void;
	};
	/** JS 默认配置 */
	javascriptDefaults: {
		setCompilerOptions(options: Record<string, unknown>): void;
		setDiagnosticsOptions(options: Record<string, unknown>): void;
	};
	/** 目标版本枚举 */
	ScriptTarget: Record<string, number>;
	/** 模块类型枚举 */
	ModuleKind: Record<string, number>;
	/** 模块解析策略枚举 */
	ModuleResolutionKind: Record<string, number>;
	/** JSX 编译模式枚举 */
	JsxEmit: Record<string, number>;
};

/**
 * 初始化 TypeScript/JavaScript 语言智能（编译选项按前端工程惯例设置；内置诊断关闭）
 * 诊断统一由主进程 LSP（workspace:lsp:diagnostics）提供，内置沙箱 worker 会误报 import
 * 幂等：编辑器挂载前调用一次即可
 *
 * info 接入扩展宿主后，TS/JS 智能由官方 typescript-basics 默认扩展经 vscode 语言服务提供，
 * info 编辑器 API 不再暴露 monaco.languages.typescript，编译器选项与诊断由 vscode 侧配置驱动，
 * info 此处仅在命名空间存在时（未启用扩展宿主）沿用既有沙箱配置，避免旧行为丢失。
 */
export function ensureTsLanguageDefaults(): void {
	if (tsDefaultsInitialized) {
		return;
	}
	tsDefaultsInitialized = true;
	const languages = monaco.languages as unknown as { typescript?: MonacoTypescriptNamespace };
	const typescript = languages.typescript;
	if (!typescript) {
		return;
	}
	typescript.typescriptDefaults.setCompilerOptions({
		target: typescript.ScriptTarget.ESNext,
		module: typescript.ModuleKind.ESNext,
		moduleResolution: typescript.ModuleResolutionKind.NodeJs,
		allowNonTsExtensions: true,
		jsx: typescript.JsxEmit.ReactJSX,
		strict: false,
		allowJs: true,
		esModuleInterop: true,
		skipLibCheck: true,
	});
	// info 内置 ts.worker 运行在沙箱中，无文件系统/node_modules/tsconfig，
	// info 会对所有 import 误报 TS2307（Cannot find module）；诊断统一由主进程 LSP 提供，
	// info 故关闭内置语义/语法/建议诊断，避免与 ide-lsp markers 重复
	typescript.typescriptDefaults.setDiagnosticsOptions({
		noSemanticValidation: true,
		noSyntaxValidation: true,
		noSuggestionDiagnostics: true,
	});
	typescript.javascriptDefaults.setCompilerOptions({
		target: typescript.ScriptTarget.ESNext,
		module: typescript.ModuleKind.ESNext,
		moduleResolution: typescript.ModuleResolutionKind.NodeJs,
		allowNonTsExtensions: true,
		jsx: typescript.JsxEmit.ReactJSX,
		strict: false,
		allowJs: true,
		esModuleInterop: true,
		skipLibCheck: true,
	});
	// info JS 同 TS：关闭内置诊断，避免沙箱 worker 对 import 误报
	typescript.javascriptDefaults.setDiagnosticsOptions({
		noSemanticValidation: true,
		noSyntaxValidation: true,
		noSuggestionDiagnostics: true,
	});
}

/**
 * 注册并应用出厂 void 主题（调用方须确保官方服务图已就绪）。
 * 官方 initialize 完成前调用 editor.defineTheme 会触发 StandaloneServices
 * 以空 override 初始化，导致后续正式 initialize 报 Services are already initialized。
 */
function applyFactoryEditorTheme(scheme: 'light' | 'dark'): void {
	// info 主题数据单一来源在 editorThemeData.ts；此处仅负责向 Monaco 注册
	monaco.editor.defineTheme('void-dark', buildVoidThemeData('dark'));
	monaco.editor.defineTheme('void-light', buildVoidThemeData('light'));
	monaco.editor.setTheme(scheme === 'light' ? 'void-light' : 'void-dark');
}

/**
 * 激活 Monaco 运行时：注册主题并登记运行时访问器。
 * 只在官方服务图确认初始化成功后执行；重复调用幂等。
 */
function activateMonacoRuntime(): void {
	if (monacoRuntimeActivated) {
		return;
	}
	monacoRuntimeActivated = true;
	const scheme = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark';
	const snapshot = readInitialWindowThemeSnapshot(readWindowThemeSearchString());
	// info 先保证出厂主题存在，再按当前/待应用外观补注册派生主题并切换
	applyFactoryEditorTheme(scheme);
	const appearance = pendingEditorAppearance?.appearance ?? snapshot?.appearanceSettings;
	if (appearance) {
		const appearanceScheme =
			pendingEditorAppearance?.scheme ?? snapshot?.effectiveScheme ?? scheme;
		monaco.editor.setTheme(ensureEditorThemeForAppearance(appearance, appearanceScheme));
	}
	// info 登记延迟访问器：壳体模块在 Monaco 加载后才能读取 markers/模型
	setMonacoRuntime(monaco);
}

/**
 * 排队等待服务图就绪后激活 Monaco 运行时。
 * 本模块可在任意窗口被静态导入，禁止在模块求值期调用 Monaco 服务 API；
 * 引导状态 idle 时由守卫主动发起幂等引导，保证非编辑器窗口的 Monaco 功能也可用。
 */
function queueMonacoRuntimeActivation(): void {
	if (monacoRuntimeActivated || monacoRuntimeActivationQueued) {
		return;
	}
	monacoRuntimeActivationQueued = true;
	void import('../../../ide/src/features/yuna/extensions/monacoServiceGraphReady')
		.then(({ ensureMonacoServiceGraphReady }) => ensureMonacoServiceGraphReady())
		.then((ready) => {
			monacoRuntimeActivationQueued = false;
			if (ready) {
				activateMonacoRuntime();
			}
		})
		.catch((error: unknown) => {
			monacoRuntimeActivationQueued = false;
			console.warn('[monacoSetup] 服务图终态守卫加载失败，Monaco 运行时保持未激活:', error);
		});
}

queueMonacoRuntimeActivation();

/**
 * 重放出厂主题：按 DOM 当前亮暗态重注册并切换出厂 void 主题（扩展宿主引导期调用）。
 *
 * 扩展宿主 initialize 早于本模块求值，官方状态栏部件创建时的当前主题是回落后的 vs，
 * 会把注册表默认紫（statusBar.noFolderBackground = #68217A）内联写在部件容器上；
 * 且官方 setTheme 对未注册主题名静默回落，故这里「先 defineTheme 再 setTheme」，
 * 保证 setTheme 的主题名必然已定义，事件驱动部件按 void 主题重涂。
 * 重复调用幂等（重复 define 同名主题无害）。
 */
export function replayEditorTheme(): void {
	// info DOM 亮暗态由入口脚本在引导前写入（data-color-scheme），此处直接读取
	const scheme = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark';
	applyFactoryEditorTheme(scheme);
}

/**
 * 按外观设置解析并注册编辑器主题，返回可直接传给 Editor theme prop 的主题名。
 * 内置默认外观返回出厂 void 主题名；自定义外观派生注册专用主题（同配置幂等复用）。
 * 颜色非法时回退出厂主题名。
 */
export function ensureEditorThemeForAppearance(
	appearance: AppAppearanceSettings,
	scheme: 'light' | 'dark'
): 'void-light' | 'void-dark' | string {
	const resolved = resolveEditorThemeForAppearance(appearance, scheme);
	const themeName = resolved?.name ?? (scheme === 'light' ? 'void-light' : 'void-dark');
	// info 服务图未就绪时只记录外观，不调用 Monaco 服务 API（调用会抢先冻结服务集合）
	if (!monacoRuntimeActivated) {
		pendingEditorAppearance = { appearance, scheme };
		return themeName;
	}
	if (resolved) {
		monaco.editor.defineTheme(resolved.name, resolved.theme);
	}
	return themeName;
}
