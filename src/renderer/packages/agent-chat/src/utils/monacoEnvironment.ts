/**
 * 必须在任何 monaco 实例初始化之前执行。
 *
 * 接入扩展宿主后，编辑器来自 `@codingame/monaco-vscode-editor-api`（与 vscode 语言服务同版本），
 * 其自带的通用 editor worker 由该包提供；TS/JSON/CSS/HTML 智能改由官方默认扩展经 vscode 语言服务提供，
 * 不再依赖各自的专用 worker（该包内也不存在这些 worker 文件）。
 *
 * 但同一窗口内仍存在使用官方 monaco 子路径导入的编辑器（如设置对话框的 raw 配置编辑器），
 * 它们按 label 请求 json/ts worker，故此处对这两个 label 仍返回官方 worker，做到两种调用方都能工作。
 *
 * 另外 `<label>` 是官方服务侧的 worker 分发契约：官方 standalone 实现会优先调用
 * `MonacoEnvironment.getWorker('workerMain.js', descriptor.label)`，返回非 undefined 即直接采用。
 * 故本函数必须覆盖官方服务实际用到的 label（当前为 `editorWorkerService` 与 `TextMateWorker`），
 * 否则会被通用 editor worker 顶替。
 */
import editorApiWorker from '@codingame/monaco-vscode-editor-api/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import textmateWorker from '@codingame/monaco-vscode-textmate-service-override/worker?worker';
// info 扩展宿主 worker：官方 WebWorkerExtensionHost 以 label `extensionHostWorkerMain` 经
// info MonacoEnvironment.getWorkerUrl 取脚本地址，再在承载 iframe 内以 blob + module worker 加载；
// info `?worker&url` 只产出打包后的独立脚本地址（不在本模块实例化 worker）。
import extensionHostWorkerUrl from '@codingame/monaco-vscode-api/workers/extensionHost.worker?worker&url';

/** Monaco 环境配置接口（按 label 分发 worker 实例或脚本地址） */
interface MonacoEnvironment {
	getWorker(workerId: string, label: string): Worker;
	/** 按 label 返回 worker 脚本地址（官方 standalone 服务优先调用；返回 undefined 则回落 descriptor） */
	getWorkerUrl?(workerId: string, label: string): string | undefined;
	/** 按 label 返回 worker 构造选项（如 module 类型） */
	getWorkerOptions?(workerId: string, label: string): WorkerOptions | undefined;
}

/** MonacoEnvironment 安装幂等守卫挂载的全局键 */
type MonacoEnvironmentGlobal = {
	/** 是否已完成一次 MonacoEnvironment 安装 */
	__yunaMonacoEnvironmentInstalled?: boolean;
	/** 运行时由 Monaco 读取的 worker 分发配置 */
	MonacoEnvironment?: MonacoEnvironment;
};

/** 安装 MonacoEnvironment（幂等：重复调用不覆盖） */
export function installMonacoEnvironment(): void {
	const globalObj = (typeof self !== 'undefined' ? self : globalThis) as unknown as MonacoEnvironmentGlobal;
	/* 已完成安装时直接返回，避免重复创建 worker 工厂 */
	if (globalObj.__yunaMonacoEnvironmentInstalled) {
		return;
	}
	/* 已有外部实现时仅记录标记，保持原有不覆盖语义 */
	if (globalObj.MonacoEnvironment) {
		globalObj.__yunaMonacoEnvironmentInstalled = true;
		return;
	}
	globalObj.MonacoEnvironment = {
		getWorker(_workerId: string, label: string): Worker {
			// info json/ts worker 的调用方是同窗口内使用官方 monaco 的编辑器（协议按官方包实现）
			if (label === 'json') {
				return new jsonWorker();
			}
			if (label === 'typescript' || label === 'javascript') {
				return new tsWorker();
			}
			// info TextMate 后台分词 worker：官方 textmate override 以 label `TextMateWorker` 请求它，
			// info 其 descriptor 未提供 `esmModuleLocationBundler`，故分发职责只能由本函数承担；
			// info 若落到通用 editor worker，worker 侧会以「Missing method $init on worker thread channel」拒绝，
			// info 导致声明式语法包（contributes.grammars）的分词整体失效。
			if (label === 'TextMateWorker') {
				return new textmateWorker();
			}
			// info 其余 label（editor / 语言服务）统一走扩展宿主版编辑器自带 worker
			return new editorApiWorker();
		},
		getWorkerUrl(_workerId: string, label: string): string | undefined {
			// info 扩展宿主 worker 脚本：承载 iframe 以 blob 包装后 import() 该地址
			if (label === 'extensionHostWorkerMain') {
				return extensionHostWorkerUrl;
			}
			// info 其余 label（含 iframe 承载页 webWorkerExtensionHostIframe）不在此接管，
			// info 交回官方回落逻辑（iframe 页由官方以 new URL(..., import.meta.url) 提供）
			return undefined;
		},
		getWorkerOptions(_workerId: string, label: string): WorkerOptions | undefined {
			// info 扩展宿主 worker 脚本为 ESM（内部 import 官方模块），必须以 module 类型加载
			if (label === 'extensionHostWorkerMain') {
				return { type: 'module' };
			}
			return undefined;
		},
	};
}

installMonacoEnvironment();
