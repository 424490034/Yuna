/**
 * MCP 资源提供方适配器：把 yuna MCP 运行时（McpClientRuntime）适配为
 * internal-URL 路由的 McpResourceProvider 缝（mcp:// handler 与 skill:// 兜底消费）。
 *
 * 资源目录按 server 懒加载并缓存（运行时发现为异步，而 provider 的目录查询是
 * 同步接口）；ensureServerResources 负责填充缓存。
 * 说明：yuna 运行时当前不暴露 URI 模板发现，templates 恒为空数组。
 */
import { McpClientRuntime } from '../../mcp/McpClientRuntime';
import type {
	McpResourceProvider,
	McpServerResourceCatalog,
} from './ideMcpUrlCore';

/** 单 server 资源目录缓存（serverId → 目录） */
const catalogCache = new Map<string, McpServerResourceCatalog>();

/**
 * 清空资源目录缓存（MCP 配置/连接变化时调用，防陈旧目录）。
 */
export function clearMcpCatalogCache(): void {
	catalogCache.clear();
}

/**
 * 创建绑定 yuna MCP 运行时的资源提供方。
 * @returns provider 实现
 */
export function createIdeMcpResourceProvider(): McpResourceProvider {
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
		/** 加载单 server 资源目录并填充缓存（发现失败按空目录处理，不阻塞读取） */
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
