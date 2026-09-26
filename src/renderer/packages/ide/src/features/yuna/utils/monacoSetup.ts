import './monacoEnvironment';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { buildVoidThemeData, resolveEditorThemeForAppearance } from './editorThemeData';
import type { AppAppearanceSettings } from './appearanceSettings';

loader.config({ monaco });

/** 导出 monaco 实例（调试探针与跨模块复用；与 loader.config 同一实例） */
export { monaco };

/** TS/JS 语言智能是否已初始化（延迟到编辑器挂载前执行，避免模块加载期启动 worker） */
let tsDefaultsInitialized = false;

/**
 * 初始化 TypeScript/JavaScript 语言智能（编译选项按前端工程惯例设置；内置诊断关闭）
 * 诊断统一由主进程 LSP（workspace:lsp:diagnostics）提供，内置沙箱 worker 会误报 import
 * 幂等：编辑器挂载前调用一次即可
 */
export function ensureTsLanguageDefaults(): void {
	if (tsDefaultsInitialized) {
		return;
	}
	tsDefaultsInitialized = true;
	monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
		target: monaco.languages.typescript.ScriptTarget.ESNext,
		module: monaco.languages.typescript.ModuleKind.ESNext,
		moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
		allowNonTsExtensions: true,
		jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
		strict: false,
		allowJs: true,
		esModuleInterop: true,
		skipLibCheck: true,
	});
	// info 内置 ts.worker 运行在沙箱中，无文件系统/node_modules/tsconfig，
	// info 会对所有 import 误报 TS2307（Cannot find module）；诊断统一由主进程 LSP 提供，
	// info 故关闭内置语义/语法/建议诊断，避免与 ide-lsp markers 重复
	monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
		noSemanticValidation: true,
		noSyntaxValidation: true,
		noSuggestionDiagnostics: true,
	});
	monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
		target: monaco.languages.typescript.ScriptTarget.ESNext,
		module: monaco.languages.typescript.ModuleKind.ESNext,
		moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
		allowNonTsExtensions: true,
		jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
		strict: false,
		allowJs: true,
		esModuleInterop: true,
		skipLibCheck: true,
	});
	// info JS 同 TS：关闭内置诊断，避免沙箱 worker 对 import 误报
	monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
		noSemanticValidation: true,
		noSyntaxValidation: true,
		noSuggestionDiagnostics: true,
	});
}

// info 主题数据单一来源在 editorThemeData.ts；此处仅负责向 Monaco 注册
monaco.editor.defineTheme('void-dark', buildVoidThemeData('dark'));
monaco.editor.defineTheme('void-light', buildVoidThemeData('light'));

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
	if (!resolved) {
		return scheme === 'light' ? 'void-light' : 'void-dark';
	}
	monaco.editor.defineTheme(resolved.name, resolved.theme);
	return resolved.name;
}
