/**
 * xd:// 挂载计划核心：工具集 → { 顶层工具, 挂载设备 } 的纯函数分层。
 *
 * xdev 关闭时原集全保留（灰度回退）；开启时 discoverable 全部移出为设备
 * （MCP 恒 discoverable 恒挂载）、essential/顶层豁免/传输工具留顶层。
 * 顶层键序 = 原集键序过滤（不重排），保证工具数组逐字节稳定（前缀缓存）。
 */
import {
	isMountableUnderXdev,
	XD_URL_PREFIX,
	type ToolLoadMode,
} from './ideToolLoadModeCore';
import type { XdevToolInstance } from './ideXdevCore';

/** aiTool 工具条目最小面（description + execute；与 IdeNativeToolEntry 形状一致） */
export type IdeToolEntryLike = {
	/** 工具描述 */
	description?: unknown;
	/** 执行器 */
	execute: (input: unknown) => Promise<unknown>;
};

/** 挂载设备条目（呈现层消费） */
export interface IdeXdevMountedEntry {
	/** 设备名（规范名，无 xd:// 前缀） */
	name: string;
	/** 设备实例（aiTool 条目形态） */
	tool: IdeToolEntryLike;
	/** 单行目录摘要 */
	summary: string;
	/** 是否第三方元数据（非内置名单；驱动描述截断与不可信标记） */
	dynamic: boolean;
}

/** 挂载计划输入 */
export interface IdeXdevMountPlanInput {
	/** 完整工具集（装配产物，键名 → aiTool 条目） */
	tools: Record<string, unknown>;
	/** 显式声明档位覆盖（工具名 → loadMode；缺省按名单兜底） */
	declaredModes?: Record<string, ToolLoadMode>;
	/** xdev 传输开关（agent.xdevTools；false 走灰度回退） */
	xdevEnabled: boolean;
	/** 内置工具名单（这些设备的摘要不做第三方截断与不可信标记） */
	builtInNames?: ReadonlySet<string>;
}

/** 挂载计划产出 */
export interface IdeXdevMountPlan {
	/** 留在顶层工具数组的子集（键序 = 原集键序过滤，不重排） */
	topTools: Record<string, unknown>;
	/** 移出为设备的工具（呈现顺序 = 原集键序） */
	mounted: IdeXdevMountedEntry[];
	/** 从顶层移除的工具名（挂载 notice 的 added 数据源） */
	removed: string[];
}

/**
 * 从 aiTool 条目提取单行摘要（description 首行；缺省回退工具名）。
 * @param entry 工具条目
 * @param name 工具名
 * @returns 摘要文本
 */
function extractSummary(entry: unknown, name: string): string {
	const description = (entry as { description?: unknown })?.description;
	if (typeof description === 'string' && description.trim()) {
		const firstLine = description.split('\n').find((line) => line.trim().length > 0);
		if (firstLine) return firstLine.trim();
	}
	return name;
}

/**
 * 计算挂载计划（纯函数；不修改输入对象）。
 * xdevEnabled=false：topTools=原集同引用、mounted=[]、removed=[]（灰度回退现状）。
 * xdevEnabled=true：isMountableUnderXdev 命中者全部移出为设备，其余留顶层。
 * @param input 计划输入
 * @returns 挂载计划
 */
export function computeXdevMountPlan(input: IdeXdevMountPlanInput): IdeXdevMountPlan {
	// info 灰度回退：xdev 关闭时工具面与现状完全一致
	if (!input.xdevEnabled) {
		return { topTools: input.tools, mounted: [], removed: [] };
	}
	const builtIn = input.builtInNames;
	const topTools: Record<string, unknown> = {};
	const mounted: IdeXdevMountedEntry[] = [];
	const removed: string[] = [];
	// info 按原集键序遍历：顶层过滤不重排（前缀缓存字节稳定），挂载序即呈现序
	for (const [name, entry] of Object.entries(input.tools)) {
		const declared = input.declaredModes?.[name];
		const mountable = isMountableUnderXdev({ name, loadMode: declared });
		if (mountable) {
			mounted.push({
				name,
				tool: entry as IdeToolEntryLike,
				summary: extractSummary(entry, name),
				// info 非内置名单 = 第三方元数据（摘要不可信标记 + 截断）
				dynamic: !builtIn?.has(name),
			});
			removed.push(name);
			continue;
		}
		topTools[name] = entry;
	}
	return { topTools, mounted, removed };
}

/**
 * 把挂载设备编译为 XdevToolInstance 形状（xd handler 派发消费）。
 * aiTool 条目的 inputSchema 经 description 形态无法直接取用，故由装配侧
 * 显式传入 schema；执行器复用条目 execute（入参即校验后 args）。
 * @param entry 挂载设备条目
 * @param jsonSchema 线 wire JSON Schema（装配侧从工具定义提取）
 * @param approvalTier 参数化审批档位（装配侧按工具族判定；缺省 read）
 * @returns 设备实例
 */
export function toXdevToolInstance(
	entry: IdeXdevMountedEntry,
	jsonSchema?: unknown,
	approvalTier?: (args: Record<string, unknown>) => 'read' | 'write' | 'exec',
): XdevToolInstance {
	return {
		name: entry.name,
		description: typeof entry.tool.description === 'string' ? entry.tool.description : undefined,
		summary: entry.summary,
		jsonSchema,
		approvalTier,
		execute: async (args, opts) => {
			// info 设备执行即条目 execute（中止透传；结果按模型可见文本形态归一）
			try {
				const result = await entry.tool.execute(args);
				opts?.onUpdate?.({ details: result });
				const text = typeof result === 'string' ? result : JSON.stringify(result);
				return { text, details: result };
			} catch (error) {
				return {
					text: error instanceof Error ? error.message : String(error),
					isError: true,
				};
			}
		},
	};
}

/**
 * 构建 MCP 路由投影（挂载的 mcp__ 工具名 → xd:// 设备指引行）。
 * 上限 64 条 / 4000 字符（超出截断并注明总数）——进 prompt 签名（MCP 路由
 * 指引是静态段的一部分；非 MCP 挂载 churn 刻意不进签名）。
 * @param mountedNames 挂载设备名列表
 * @returns 投影文本；无 MCP 设备时空串
 */
export function projectMcpXdevGuidance(mountedNames: readonly string[]): string {
	const mcpNames = mountedNames.filter((name) => name.startsWith('mcp__'));
	if (mcpNames.length === 0) return '';
	const MAX_ENTRIES = 64;
	const MAX_CHARS = 4000;
	// info 有序截断：前 64 条 + 总数注明
	const lines: string[] = [];
	let used = 0;
	for (const name of mcpNames.slice(0, MAX_ENTRIES)) {
		const line = `- ${name} → ${XD_URL_PREFIX}${name}`;
		if (used + line.length > MAX_CHARS) break;
		used += line.length;
		lines.push(line);
	}
	const truncated = mcpNames.length - lines.length;
	const header = `MCP 工具已按需挂载为设备（${mcpNames.length} 个）：`;
	const footer = truncated > 0 ? `\n（其余 ${truncated} 个见 read xd:// 清单）` : '';
	return `${header}\n${lines.join('\n')}${footer}\n执行：write ${XD_URL_PREFIX}<工具名>，content 为 JSON 参数。`;
}
