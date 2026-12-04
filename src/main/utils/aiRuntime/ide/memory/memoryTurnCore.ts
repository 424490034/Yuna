// info 记忆轮次接线（P3.3 接线启用）：门面 + 调用者三态 + 持久 recall（prompt 字节稳定）
// info 供系统提示构建消费；把原本定义未接线的 MemoryRuntimeCore / resolveMemoryCaller /
// info persistRecall / findPersistedRecall / commitRecall / createMemoryPromptPreparation 接入真实轮次。
import path from 'node:path';

import { MemoryRuntimeCore, commitRecall, findPersistedRecall } from './memoryRuntimeCore';
import { resolveMemoryCaller, type MemoryCallerContext, type MemoryCallerResolution } from './memoryCallerCore';
import { createMemoryPromptPreparation } from './memoryBackendTypes';
import { createDeferredMemoryRecall } from './compactionMemoryRecallCore';
import { drainPendingDecisionDeltas } from './decisionDeltaQueue';
import { MEMORY_DIR } from './memdir';
import { AgentRegistryCore } from '../registry/agentRegistryCore';

// info 当前轮次调用者上下文（装配期设置；记忆构建期消费）
let currentCaller: MemoryCallerContext | undefined;

// info 记忆轮次运行参数快照（cwd/agentDir/settings；创建加载器时固化，避免并发会话覆写）
interface MemoryTurnSnapshot {
	// info 工作目录
	cwd: string;
	// info 代理目录
	agentDir: string;
	// info 任务深度
	taskDepth: number;
	// info 设置快照
	settings?: Record<string, unknown>;
}

// info 当前轮次记忆运行参数（cwd/agentDir/settings；供压缩前钩子复用后端生命周期）
let currentTurnMemory: MemoryTurnSnapshot | undefined;

/**
 * 设置当前轮次记忆调用者上下文（子代理装配期设置；主代理轮为 undefined → legacy）。
 * @param context 调用者上下文
 */
export function setMemoryTurnCaller(context: MemoryCallerContext | undefined): void {
	currentCaller = context;
}

/**
 * 解析当前调用者三态（以进程级 AgentRegistry 为注册表缝）。
 * @returns 三态解析结果（bound / stale-named / legacy）
 */
export function resolveCurrentMemoryCaller(): MemoryCallerResolution {
	return resolveMemoryCaller(currentCaller, {
		get: (id) => {
			const ref = AgentRegistryCore.global().get(id);
			return ref ? { id: ref.id } : undefined;
		},
	});
}

/**
 * 构建记忆系统提示追加段（门面解析后端 + 调用者三态作用域 + 持久 recall 字节稳定）。
 * 同一 (后端 / 工作区 / 调用者) 键跨轮复用首轮字节串，护 provider 前缀缓存。
 * @param input agentDir / cwd / 设置快照
 * @returns 记忆提示段；无内容 undefined
 */
export async function buildMemoryPromptSection(input: {
	agentDir: string;
	cwd: string;
	taskDepth?: number;
	settings?: Record<string, unknown>;
}): Promise<string | undefined> {
	// info 先触发待处理记忆 outbox 的异步合并，避免读取到旧视图
	void drainPendingDecisionDeltas(path.join(input.cwd, MEMORY_DIR)).catch(() => undefined);
	// info 记录本轮记忆上下文，供压缩前按同一 cwd/agentDir/taskDepth 快照复用
	currentTurnMemory = {
		cwd: input.cwd,
		agentDir: input.agentDir,
		taskDepth: input.taskDepth ?? 0,
		settings: input.settings,
	};
	const runtime = new MemoryRuntimeCore(input.settings);
	// info 按状态启动，注入 cwd/配置/taskDepth，供子代理读取自身层级
	await runtime.start({
		cwd: input.cwd,
		agentDir: input.agentDir,
		taskDepth: input.taskDepth ?? 0,
		settings: input.settings,
	});
	// info 调用者三态：bound 用真实 id、stale-named 保留具名（绝不回退 legacy）、legacy 无 id
	const caller = resolveCurrentMemoryCaller();
	const key = `memory:${runtime.id}:${input.cwd}:${caller.agentId ?? 'legacy'}`;
	const cached = findPersistedRecall(key);
	if (cached !== undefined) {
		return cached.length > 0 ? cached : undefined;
	}
	// info 调用者身份注入后端设置（scoped 查找后端消费）
	const scopedSettings: Record<string, unknown> = {
		...(input.settings ?? {}),
		memoryCallerId: caller.agentId,
		memoryCallerKind: caller.kind,
	};
	// info 轮首提示注入钩子优先（新会话首答唯一注入点）；未实现则回落系统提示段
	const preparation = await runtime.prepareFirstTurnPrompt({ promptText: '' });
	let content: string;
	if (preparation?.context !== undefined) {
		content = preparation.context;
		// info 代际门提交（首答注入即固化，跨轮字节稳定）
		commitRecall(key, preparation, content);
	} else {
		const instructions = await runtime.buildDeveloperInstructions(input.agentDir, input.cwd, scopedSettings);
		content = instructions ?? '';
		// info 代际门提交：首轮构建即固化（旧代/重复提交被拒，防提示漂移）
		commitRecall(key, createMemoryPromptPreparation({ context: content }), content);
	}
	return content.length > 0 ? content : undefined;
}

/**
 * 快照当前轮次记忆运行参数（值拷贝顶层字段与设置，供惰性召回独立持有）。
 * @returns 快照；当前轮次未装配 undefined
 */
function captureMemoryTurnSnapshot(): MemoryTurnSnapshot | undefined {
	const current = currentTurnMemory;
	if (!current) return undefined;
	return {
		cwd: current.cwd,
		agentDir: current.agentDir,
		taskDepth: current.taskDepth,
		...(current.settings ? { settings: { ...current.settings } } : {}),
	};
}

/**
 * 使用指定快照召回压缩前记忆上下文（与模块级当前轮次解耦）。
 * @param snapshot 记忆轮次快照
 * @param messages 待摘要消息文本
 * @param signal 压缩轮次中止信号
 * @returns 记忆上下文；无快照/已取消/无产出 undefined
 */
async function recallPreCompactionMemory(
	snapshot: MemoryTurnSnapshot | undefined,
	messages: readonly string[],
	signal?: AbortSignal,
): Promise<string | undefined> {
	if (!snapshot || signal?.aborted) return undefined;
	const runtime = new MemoryRuntimeCore(snapshot.settings);
	// info 有状态生命周期：注入快照 cwd/设置（后端钩子读取会话上下文）
	await runtime.start({
		cwd: snapshot.cwd,
		agentDir: snapshot.agentDir,
		taskDepth: snapshot.taskDepth,
		settings: snapshot.settings,
	});
	// info 启动期间可能已取消：不再发起召回
	if (signal?.aborted) return undefined;
	return runtime.preCompactionContext(messages, signal);
}

/**
 * 构建压缩前记忆上下文（记忆后端 preCompactionContext 钩子；拼入摘要 prompt）。
 * 失败静默返回 undefined（记忆后端异常不得阻断压缩恢复路径）。
 * @param messages 待摘要消息文本
 * @param signal 压缩轮次中止信号
 * @returns 记忆上下文；无可用后端/已取消/无产出 undefined
 */
export async function buildPreCompactionMemoryContext(
	messages: readonly string[],
	signal?: AbortSignal,
): Promise<string | undefined> {
	return recallPreCompactionMemory(captureMemoryTurnSnapshot(), messages, signal);
}

/**
 * 创建压缩前记忆上下文的惰性加载器：压缩路径实际消费时才召回，取消后跳过。
 * 创建时快照本轮上下文，后续并发会话覆写模块态不影响本次召回。
 * @param messages 待摘要消息文本
 * @param signal 压缩轮次中止信号
 * @returns 惰性加载函数
 */
export function createPreCompactionMemoryLoader(
	messages: readonly string[],
	signal?: AbortSignal,
): () => Promise<string | undefined> {
	// info 创建时快照：召回改用快照，避免读取被并发会话覆写的模块态
	const snapshot = captureMemoryTurnSnapshot();
	return createDeferredMemoryRecall({
		recall: (recallSignal) => recallPreCompactionMemory(snapshot, messages, recallSignal),
		...(signal ? { signal } : {}),
	});
}
