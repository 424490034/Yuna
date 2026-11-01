/**
 * MCP 资源提供方适配器：把 yuna MCP 运行时（McpClientRuntime）适配为
 * internal-URL 路由的 McpResourceProvider 缝（mcp:// handler 与 skill:// 兜底消费）。
 *
 * 资源目录按 server 懒加载并缓存（运行时发现为异步，而 provider 的目录查询是
 * 同步接口）；ensureServerResources 负责填充缓存（每次调用都重取，不复用旧条目）。
 * URI 模板经 listDiscoveredResourceTemplates（协议 listResources 响应携带
 * resourceTemplates）填充并参与模板匹配路径。
 * 连接状态变化（重连/换配置）时经 onStatusChanged 订阅整体失效缓存，
 * 防止旧连接的目录条目陈旧命中。
 */
import { McpClientRuntime } from '../../mcp/McpClientRuntime';
import type {
	McpResourceProvider,
	McpServerResourceCatalog,
} from './ideMcpUrlCore';

/** 单 server 资源目录缓存（serverId → 目录） */
const catalogCache = new Map<string, McpServerResourceCatalog>();

/** 状态变更订阅守卫（进程级一次；防 createIdeMcpResourceProvider 重复订阅） */
let statusWired = false;

/**
 * 清空资源目录缓存（连接状态变化时经订阅自动调用；配置重载等场景亦可手动调用）。
 */
export function clearMcpCatalogCache(): void {
	catalogCache.clear();
}

/**
 * 接线连接状态变更 → 目录缓存失效（进程级一次）。
 * server 断开/重连/换配置后其资源目录可能整体换代，缓存必须失效重取。
 */
function ensureCatalogCacheWiring(): void {
	if (statusWired) return;
	statusWired = true;
	McpClientRuntime.onStatusChanged(() => clearMcpCatalogCache());
}

/**
 * 创建绑定 yuna MCP 运行时的资源提供方。
 * @returns provider 实现
 */
export function createIdeMcpResourceProvider(): McpResourceProvider {
	ensureCatalogCacheWiring();
	return {
		/** 已连接 server 列表（运行时状态过滤） */
		getConnectedServers(): string[] {
			const infos = McpClientRuntime.getAllRuntimeInfos();
			return Object.entries(infos)
				.filter(([, info]) => info.status === 'connected')
				.map(([serverId]) => serverId);
		},
		/** 单 server 资源目录（同步读缓存；未加载返回 undefined） */
		getServerResources(name: string): McpServerResourceCatalog | undefined {
			return catalogCache.get(name);
		},
		/** 加载单 server 资源目录并填充缓存（每次重取；发现失败按空目录处理，不阻塞读取） */
		async ensureServerResources(name: string): Promise<void> {
			try {
				const [resources, templates] = await Promise.all([
					McpClientRuntime.listDiscoveredResources(name),
					McpClientRuntime.listDiscoveredResourceTemplates(name),
				]);
				catalogCache.set(name, {
					resources: resources.map((resource) => ({ uri: resource.uri })),
					// info URI 模板（协议 listResources 响应携带；模板匹配路径消费）
					templates: templates.map((template) => ({ uriTemplate: template.uriTemplate })),
				});
			} catch {
				catalogCache.set(name, { resources: [], templates: [] });
			}
		},
		/** 读单 server 指定 URI 资源；abort signal 贯穿到传输层（中止即取消在途读取）；无内容时 undefined */
		async readServerResource(name: string, uri: string, options?: { signal?: AbortSignal }) {
			const content = await McpClientRuntime.readResource(name, uri, { signal: options?.signal });
			// info readResource 返回单资源；contents 多块平铺兼容
			const blocks = content.contents ?? [
				{ uri: content.uri, mimeType: content.mimeType, text: content.text, blob: content.blob },
			];
			return {
				contents: blocks.map((block) => ({
					text: block.text,
					blob: block.blob,
					mimeType: block.mimeType,
				})),
			};
		},
		/** 等待挂起连接就绪（yuna 连接为显式触发，无全局挂起等待：恒立即返回） */
		async waitForPendingConnections(): Promise<void> {
			// info yuna MCP 连接由设置/工具显式触发，无延迟启动窗口
		},
	};
}
