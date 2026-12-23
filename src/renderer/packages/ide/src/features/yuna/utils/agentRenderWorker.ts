/**
 * 渲染 worker 入口：接收可序列化请求，执行 diff 解析 / Shiki 高亮后回传结果。
 * 通过 Vite `?worker` 实例化，构建产物由 vite.config.ts 的 worker.format='es' 保证动态 import 可用。
 */
import { isAgentRenderWorkerRequest } from '../../../../../agent-chat/src/utils/agentRenderWorkerProtocol';
import { runAgentRenderTask } from './agentRenderWorkerCore';

/** worker 作用域所需的最小接口，避免依赖 webworker lib */
interface RenderWorkerScope {
	onmessage: ((event: MessageEvent<unknown>) => void) | null;
	postMessage: (message: unknown) => void;
}

/** 当前 worker 全局作用域 */
const scope = globalThis as unknown as RenderWorkerScope;

scope.onmessage = (event: MessageEvent<unknown>) => {
	if (!isAgentRenderWorkerRequest(event.data)) {
		return;
	}
	const { id, task } = event.data;
	void runAgentRenderTask(task).then(
		(result) => {
			scope.postMessage({ id, ok: true, result });
		},
		(error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			scope.postMessage({ id, ok: false, error: message });
		}
	);
};
