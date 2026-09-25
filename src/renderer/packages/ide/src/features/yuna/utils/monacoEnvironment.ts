/**
 * 必须在任何 `monaco-editor` 初始化之前执行。
 * 编辑器 worker 按 label 分发：ts/js/json 走语言专用 worker（诊断/hover/跳转），其余共用通用 editor worker。
 * 同时在 monaco 模块加载前注入简体中文 NLS 表（编辑器内置菜单/提示随系统语言中文化）。
 */
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { MONACO_NLS_MESSAGES_ZH_CN, MONACO_NLS_LANGUAGE_ZH_CN } from './monacoNlsZhCn.generated';

/** Monaco 环境配置接口（getWorker 按 language label 分发 worker 实例） */
interface MonacoEnvironment {
	getWorker(workerId: string, label: string): Worker;
}

/** 注入简体中文 NLS 表（必须在 monaco-editor 模块求值前完成；幂等） */
function installMonacoNls(): void {
	const nlsGlobal = globalThis as typeof globalThis & {
		_VSCODE_NLS_MESSAGES?: string[];
		_VSCODE_NLS_LANGUAGE?: string;
	};
	if (nlsGlobal._VSCODE_NLS_MESSAGES != null) {
		return;
	}
	nlsGlobal._VSCODE_NLS_MESSAGES = MONACO_NLS_MESSAGES_ZH_CN;
	nlsGlobal._VSCODE_NLS_LANGUAGE = MONACO_NLS_LANGUAGE_ZH_CN;
}

/** 安装 MonacoEnvironment（幂等：重复调用不覆盖） */
function installMonacoEnvironment(): void {
	const globalObj = typeof self !== 'undefined' ? self : globalThis;
	const candidate = globalObj as unknown as {
		MonacoEnvironment?: MonacoEnvironment;
	};
	if (candidate.MonacoEnvironment) {
		return;
	}
	candidate.MonacoEnvironment = {
		getWorker(_workerId: string, label: string): Worker {
			if (label === 'json') {
				return new jsonWorker();
			}
			if (label === 'typescript' || label === 'javascript') {
				return new tsWorker();
			}
			return new editorWorker();
		},
	};
}

installMonacoNls();
installMonacoEnvironment();
