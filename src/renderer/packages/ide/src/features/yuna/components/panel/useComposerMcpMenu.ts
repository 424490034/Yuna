// info 嵌入面板 + 菜单 MCP 数据源：真实 mcp:* 通道拉取、SSE 实时状态合并、启停与重试
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../i18n';
import { useMcpStatusEvents } from '../../hooks/useMcpStatusEvents';
import type { ComposerPlusMcpItem } from '../menus/ComposerPlusMenu';
import type { McpServerConfig, McpServerStatus } from '../../types/mcpTypes';
import { useAppShellChromeCore } from '../shell/appShellContexts';

// info hook 输出：菜单项列表与启停/重试动作
export interface UseComposerMcpMenuResult {
	// info 合并了配置与实时状态的 MCP 菜单项
	servers: ComposerPlusMcpItem[];
	// info 启停（乐观更新 + 真实写回，失败回滚并提示）
	toggle: (id: string, nextEnabled: boolean) => Promise<void>;
	// info 重试单个 server 连接（复用宿主 /mcp/retry）
	retry: (id: string) => Promise<void>;
}

// info 平台壳列表/状态回包形状
interface McpServersResponse {
	// info 宿主 MCP 配置列表
	servers?: McpServerConfig[];
}

// info 平台壳状态回包形状
interface McpStatusesResponse {
	// info 宿主 MCP 运行状态快照
	statuses?: McpServerStatus[];
}

// info 保存回包形状
interface McpSaveResponse {
	// info 写入是否成功
	ok?: boolean;
}

/**
 * 嵌入面板 + 菜单 MCP 状态 Hook
 *
 * @param plusMenuOpen + 菜单展开态（展开即拉一次列表与状态，关闭保留已拉数据）
 */
export function useComposerMcpMenu(plusMenuOpen: boolean): UseComposerMcpMenuResult {
	const { shell } = useAppShellChromeCore();
	const { t } = useI18n();
	// info 配置与一次性状态快照（真实 mcp:getServers / mcp:getStatuses）
	const [configs, setConfigs] = useState<McpServerConfig[]>([]);
	const [statuses, setStatuses] = useState<McpServerStatus[]>([]);
	// info SSE 实时状态（首帧快照 + 增量 upsert）；retryServer 走真实 /mcp/retry
	const { statuses: liveStatuses, retryServer } = useMcpStatusEvents();

	// info 回调经 ref 读取最新值，避免闭包持有旧配置/壳/文案
	const shellRef = useRef(shell);
	shellRef.current = shell;
	const configsRef = useRef(configs);
	configsRef.current = configs;
	const tRef = useRef(t);
	tRef.current = t;
	// info 请求序号：后发请求覆盖先发，防止旧回包回写
	const seqRef = useRef(0);

	/** 拉取一次配置与状态；失败静默为空列表，不阻塞菜单 */
	const refresh = useCallback(async () => {
		const currentShell = shellRef.current;
		if (!currentShell) {
			setConfigs([]);
			setStatuses([]);
			return;
		}
		const seq = ++seqRef.current;
		try {
			const [serversRes, statusesRes] = (await Promise.all([
				currentShell.invoke('mcp:getServers'),
				currentShell.invoke('mcp:getStatuses'),
			])) as [McpServersResponse | undefined, McpStatusesResponse | undefined];
			if (seq !== seqRef.current) {
				return;
			}
			setConfigs(Array.isArray(serversRes?.servers) ? serversRes.servers : []);
			setStatuses(Array.isArray(statusesRes?.statuses) ? statusesRes.statuses : []);
		} catch {
			if (seq !== seqRef.current) {
				return;
			}
			// info 后端不可达：保持空列表（菜单展示空态），不伪造数据
			setConfigs([]);
			setStatuses([]);
		}
	}, []);

	// info 展开 + 菜单时拉取一次；无壳时直接清空，不发起请求
	useEffect(() => {
		if (!shell) {
			setConfigs([]);
			setStatuses([]);
			return;
		}
		if (!plusMenuOpen) {
			return;
		}
		void refresh();
	}, [plusMenuOpen, refresh, shell]);

	/** 合并配置与状态：SSE 实时状态优先，其次一次性快照，最后按启用态兜底 */
	const servers = useMemo<ComposerPlusMcpItem[]>(() => {
		const statusById = new Map(statuses.map((status) => [status.id, status]));
		return configs.map((server) => {
			const enabled = server.enabled !== false;
			const snapshot = statusById.get(server.id);
			const live = liveStatuses[server.id];
			return {
				id: server.id,
				name: server.name,
				enabled,
				transport: server.transport,
				status: live?.status ?? snapshot?.status ?? (enabled ? 'not_started' : 'disabled'),
				error: live?.error ?? snapshot?.error,
				toolsCount: live?.toolCount ?? snapshot?.tools?.length ?? 0,
			};
		});
	}, [configs, statuses, liveStatuses]);

	/** 启停：先乐观更新，写入成功后重拉真实列表；失败回滚并提示 */
	const toggle = useCallback(
		async (id: string, nextEnabled: boolean): Promise<void> => {
			const currentShell = shellRef.current;
			const current = configsRef.current.find((server) => server.id === id);
			if (!currentShell || !current) {
				return;
			}
			setConfigs((prev) =>
				prev.map((server) =>
					server.id === id ? { ...server, enabled: nextEnabled } : server
				)
			);
			try {
				const resp = (await currentShell.invoke('mcp:saveServer', {
					...current,
					enabled: nextEnabled,
				})) as McpSaveResponse | null | undefined;
				if (!resp || resp.ok === false) {
					throw new Error('mcp-save-failed');
				}
				await refresh();
			} catch {
				setConfigs((prev) =>
					prev.map((server) =>
						server.id === id ? { ...server, enabled: current.enabled } : server
					)
				);
				message.error(tRef.current('composer.plusMcpToggleFailed'));
			}
		},
		[refresh]
	);

	/** 重试：复用 SSE hook 的真实 /mcp/retry；失败由事件流回推错误态 */
	const retry = useCallback(
		async (id: string): Promise<void> => {
			try {
				await retryServer(id);
			} catch {
				// info 重试失败不额外提示，避免与状态流错误重复打扰
			}
		},
		[retryServer]
	);

	return { servers, toggle, retry };
}
