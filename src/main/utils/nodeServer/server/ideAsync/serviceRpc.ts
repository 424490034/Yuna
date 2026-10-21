/**
 * serviceRpc — IDE 常驻服务 RPC（列举 / 状态 / 日志 / 停止 / 重启）。
 *
 * 渲染层经本通道查询与操作常驻服务；实际的服务进程由守护进程监管。
 * 守护进程不可用时返回「服务状态不可用 + 错误原因」，不抛异常中断调用。
 */

import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { readIdeRootForWindow } from './workspaceWindowRoots';
import { readSnapshot, resolveThreadWorkspaceRoot } from './chatRpc';import { createDaemonClient } from '../../../aiRuntime/ide/services/daemon/daemonClient';
import { createServiceRegistryService } from '../../../aiRuntime/ide/services/daemon/serviceRegistry';
import { resolveBrokerScriptPath } from '../../../aiRuntime/ide/services/daemon/brokerPath';
import { readIdeUserDataDir, readExecChannelCapabilities } from '../../../aiRuntime/ide/chat/ideChatService';

/** 常驻服务 RPC 请求 */
export type IdeServiceRpcReq = {
	/** 动作名（services:list / services:status / services:logs / services:stop / services:restart） */
	action?: string;
	/** 动作参数 */
	args?: unknown[];
	/** 窗口标识（决定工作区根） */
	yunaWinId?: string;
};

/** 常驻服务 RPC 响应 */
export type IdeServiceRpcResp = Record<string, unknown>;

/** 逻辑函数参数 */
type Props = LogicFuncProps<IdeServiceRpcReq, IdeServiceRpcResp>;

/** 注册表缓存（按工作区根） */
const registries = new Map<string, ReturnType<typeof createServiceRegistryService>>();

/**
 * 取（必要时创建）工作区对应的常驻服务注册表。
 * @param workspaceRoot 工作区根
 * @returns 注册表；守护进程不可用时为 null
 */
async function getRegistry(
	workspaceRoot: string,
): Promise<ReturnType<typeof createServiceRegistryService> | null> {
	const cached = registries.get(workspaceRoot);
	if (cached) {
		return cached;
	}
	try {
		const client = await createDaemonClient({
			userDataDir: readIdeUserDataDir(),
			projectDir: workspaceRoot,
			brokerScriptPath: resolveBrokerScriptPath(),
			log: (message) => aiLogger.info(message),
		});
		const registry = createServiceRegistryService({
			client,
			log: (message) => aiLogger.info(message),
		});
		registries.set(workspaceRoot, registry);
		return registry;
	} catch (err) {
		aiLogger.info(
			`service registry unavailable: ${err instanceof Error ? err.message : String(err)}`,
		);
		return null;
	}
}

/**
 * 解析常驻服务所在的工作区根。
 *
 * 优先用线程归属的工作区根（与对话侧同源）；无线程参数时回落窗口根。
 * @param callerWinId 窗口标识
 * @param threadIdArg 线程标识（可选）
 * @returns 工作区根；未打开工作区时为 null
 */
function resolveServiceWorkspaceRoot(
	callerWinId: string,
	threadIdArg: unknown,
): string | null {
	if (typeof threadIdArg === 'string' && threadIdArg) {
		const root = resolveThreadWorkspaceRoot(readSnapshot(), threadIdArg, callerWinId);
		if (root) {
			return root;
		}
	}
	return readIdeRootForWindow(callerWinId);
}

/** /ide/service/rpc：常驻服务列举与操作 */
export default async function (props: Props): Promise<IdeServiceRpcResp> {
	const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
	const action = typeof body.action === 'string' ? body.action : '';
	const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
	const args = Array.isArray(body.args) ? body.args : [];
	if (!action || !callerWinId) {
		return { ok: false, error: 'action and yunaWinId are required' };
	}
	if (action === 'services:capability') {
		// info 能力开关：渲染层据此决定是否展示常驻服务列表（与工作区无关）
		return { ok: true, enabled: readExecChannelCapabilities().serviceEnabled };
	}
	// info 线程标识作为最后一个参数（渲染层与工具侧口径一致）
	const threadIdArg = args.find((item) => typeof item === 'string' && item.startsWith('thread-'));
	const workspaceRoot = resolveServiceWorkspaceRoot(callerWinId, threadIdArg);
	if (!workspaceRoot) {
		return { ok: false, error: 'no workspace is open' };
	}
	const registry = await getRegistry(workspaceRoot);
	if (!registry) {
		return { ok: false, error: 'service status unavailable: the persistent service daemon is not reachable' };
	}
	const name = typeof args[0] === 'string' ? args[0].trim() : '';
	try {
		switch (action) {
			case 'services:list': {
				const snapshots = await registry.operations.list();
				return {
					ok: true,
					services: snapshots.map((snapshot) => ({
						name: snapshot.name,
						state: snapshot.state,
						mode: snapshot.detached ? 'detached' : snapshot.persist ? 'persist' : 'session',
						pid: snapshot.pid ?? null,
						startedAt: snapshot.startedAt,
						ready: snapshot.readyAt !== undefined,
					})),
				};
			}
			case 'services:status': {
				if (!name) {
					return { ok: false, error: 'service name is required' };
				}
				const snapshot = await registry.operations.find(name);
				if (!snapshot) {
					return { ok: false, error: `service not found: ${name}` };
				}
				return {
					ok: true,
					service: {
						name: snapshot.name,
						state: snapshot.state,
						mode: snapshot.detached ? 'detached' : snapshot.persist ? 'persist' : 'session',
						pid: snapshot.pid ?? null,
						startedAt: snapshot.startedAt,
						ready: snapshot.readyAt !== undefined,
						statusText: registry.operations.statusText(snapshot),
					},
				};
			}
			case 'services:logs': {
				if (!name) {
					return { ok: false, error: 'service name is required' };
				}
				const lines = typeof args[1] === 'number' ? args[1] : 200;
				const text = await registry.operations.logs(name, { lines });
				return { ok: true, text };
			}
			case 'services:stop': {
				if (!name) {
					return { ok: false, error: 'service name is required' };
				}
				const snapshot = await registry.operations.stop(name);
				return { ok: true, statusText: registry.operations.statusText(snapshot) };
			}
			case 'services:restart': {
				if (!name) {
					return { ok: false, error: 'service name is required' };
				}
				const snapshot = await registry.operations.restart(name);
				return { ok: true, statusText: registry.operations.statusText(snapshot) };
			}
			default:
				return { ok: false, error: `unknown action: ${action}` };
		}
	} catch (err) {
		return { ok: false, error: err instanceof Error ? err.message : String(err) };
	}
}
