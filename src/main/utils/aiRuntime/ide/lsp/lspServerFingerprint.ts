/**
 * lspServerFingerprint — 服务器配置快照指纹。
 *
 * 热重载据此判断配置是否真的变化；键排序保证同一配置集合得到稳定指纹。
 */
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';

/** 生成稳定指纹（键排序后序列化） */
export function serversFingerprint(servers: Record<string, ScopedLspServerConfig>): string {
	return JSON.stringify(
		Object.keys(servers)
			.sort()
			.map((serverId) => [serverId, servers[serverId]])
	);
}
