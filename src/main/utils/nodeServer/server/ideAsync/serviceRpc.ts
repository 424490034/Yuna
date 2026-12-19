/**
 * serviceRpc — IDE 常驻服务 RPC（列举 / 状态 / 日志 / 停止 / 重启）。
 *
 * 渲染层经本通道查询与操作常驻服务；实际的服务进程由守护进程监管。
 * 守护进程不可用时返回「服务状态不可用 + 错误原因」，不抛异常中断调用。
 * 面板口径按会话收敛：只暴露来源线程为本会话、且处于非终态的条目；
 * 模型侧控制面走各自的注册表路径，不经本通道，口径保持工作区级。
 * 可见性口径澄清：面板可见性是「展示过滤」，不构成安全边界，跨窗口 / 跨线程的真正授权由守护进程侧承担。
 */

import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { readIdeRootForWindow } from './workspaceWindowRoots';
import { readSnapshot, resolveThreadWorkspaceRoot } from './chatRpc';
import { createDaemonClient } from '../../../aiRuntime/ide/services/daemon/daemonClient';
import {
	createServiceRegistryService,
	type ServiceRegistryService,
} from '../../../aiRuntime/ide/services/daemon/serviceRegistry';
import { resolveBrokerScriptPath } from '../../../aiRuntime/ide/services/daemon/brokerPath';
import { readIdeUserDataDir, readExecChannelCapabilities } from '../../../aiRuntime/ide/chat/ideChatService';
import { filterVisibleServices } from '../../../aiRuntime/ide/services/daemon/serviceVisibilityCore';
import type { DaemonSnapshot } from '../../../aiRuntime/ide/services/daemon/protocolTypes';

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
const registries = new Map<string, ServiceRegistryService>();

/**
 * 各动作的会话标识参数位次：列举为第 0 位；读日志为第 2 位（名称、行数、会话标识）；
 * 状态 / 停止 / 重启为第 1 位（名称、会话标识）。
 */
const OWNER_ARG_INDEX: Record<string, number> = {
	'services:list': 0,
	'services:status': 1,
	'services:logs': 2,
	'services:stop': 1,
	'services:restart': 1,
};

/** 服务名缺失时的统一错误响应 */
const NAME_REQUIRED_ERROR = { ok: false, error: 'service name is required' };

/** 取（必要时创建）工作区对应的常驻服务注册表（守护进程不可用时为 null） */
async function getRegistry(
	workspaceRoot: string,
): Promise<ServiceRegistryService | null> {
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
 * 解析常驻服务所在的工作区根：优先用线程归属的工作区根（与对话侧同口径），
 * 无线程参数时回落窗口根；未打开工作区时为 null。
 */
function resolveServiceWorkspaceRoot(
	callerWinId: string,
	threadIdArg: string | undefined,
): string | null {
	if (typeof threadIdArg === 'string' && threadIdArg) {
		const root = resolveThreadWorkspaceRoot(readSnapshot(), threadIdArg, callerWinId);
		if (root) {
			return root;
		}
	}
	return readIdeRootForWindow(callerWinId);
}

/**
 * 按动作位次解析请求声明的会话标识：位次缺失或取值不以 thread- 开头时视为未声明（owner 缺省）。
 * 不做「遍历参数找前缀」：服务名允许 thread- 前缀，遍历会被服务名误命中。
 */
function readDeclaredThreadId(action: string, args: unknown[]): string | undefined {
	const index = OWNER_ARG_INDEX[action];
	if (index === undefined) {
		return undefined;
	}
	const raw = args[index];
	if (typeof raw !== 'string') {
		return undefined;
	}
	const trimmed = raw.trim();
	return trimmed.startsWith('thread-') ? trimmed : undefined;
}

/**
 * 解析会话归属（owner）：仅接受服务端快照中真实存在的线程标识，
 * 凭空构造的 threadId 视为无归属，不允许调用方自报会话标识获取其它会话的条目。
 */
function resolveOwnerThread(threadIdArg: string | undefined): string | undefined {
	if (!threadIdArg) {
		return undefined;
	}
	const snapshot = readSnapshot();
	const known = snapshot.threads.some((thread) => thread.id === threadIdArg);
	return known ? threadIdArg : undefined;
}

/**
 * 查找对当前会话可见的服务条目：来源线程为本会话且未进入终态；
 * 不可见与不存在同等对待。
 */
async function findVisibleService(input: {
	/** 服务注册表 */
	registry: ServiceRegistryService;
	/** 服务名 */
	name: string;
	/** 来源线程标识 */
	owner: string | undefined;
}): Promise<DaemonSnapshot | undefined> {
	const snapshots = await input.registry.operations.list();
	const visible = filterVisibleServices(snapshots, input.owner);
	return visible.find((snapshot) => snapshot.name === input.name);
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
	// info 会话标识按各动作的固定位次解析（不用「遍历找前缀」，避免误命中服务名）
	const declaredThreadId = readDeclaredThreadId(action, args);
	const ownerThreadId = resolveOwnerThread(declaredThreadId);
	const workspaceRoot = resolveServiceWorkspaceRoot(callerWinId, ownerThreadId);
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
				const visible = filterVisibleServices(snapshots, ownerThreadId);
				return {
					ok: true,
					services: visible.map((snapshot) => ({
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
				if (!name) return NAME_REQUIRED_ERROR;
				const snapshot = await findVisibleService({ registry, name, owner: ownerThreadId });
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
				if (!name) return NAME_REQUIRED_ERROR;
				const visible = await findVisibleService({ registry, name, owner: ownerThreadId });
				if (!visible) {
					return { ok: false, error: `service not found: ${name}` };
				}
				const lines = typeof args[1] === 'number' ? args[1] : 200;
				const text = await registry.operations.logs(name, { lines });
				return { ok: true, text };
			}
			case 'services:stop': {
				if (!name) return NAME_REQUIRED_ERROR;
				const visible = await findVisibleService({ registry, name, owner: ownerThreadId });
				if (!visible) {
					return { ok: false, error: `service not found: ${name}` };
				}
				const snapshot = await registry.operations.stop(name);
				return { ok: true, statusText: registry.operations.statusText(snapshot) };
			}
			case 'services:restart': {
				if (!name) return NAME_REQUIRED_ERROR;
				const visible = await findVisibleService({ registry, name, owner: ownerThreadId });
				if (!visible) {
					return { ok: false, error: `service not found: ${name}` };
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
