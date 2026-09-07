/**
 * 必须在任何 `monaco-editor` 初始化之前执行。
 * 编辑器 worker 按 label 分发：ts/js/json 走语言专用 worker（诊断/hover/跳转），其余共用通用 editor worker。
 */
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

/** Monaco 环境配置接口（getWorker 按 language label 分发 worker 实例） */
interface MonacoEnvironment {
	getWorker(workerId: string, label: string): Worker;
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

installMonacoEnvironment();
