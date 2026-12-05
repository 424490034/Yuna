import type { LogicFuncProps } from '../../router';

export type IdeMcpRpcReq = {
  /** MCP 动作（connect/disconnect/remove/statuses） */
  action?: string;
  /** 动作参数（与渲染层 shell.invoke 的实参列表一致，按序展开） */
  args?: unknown[];
};

export type IdeMcpRpcResp = Record<string, unknown>;

type Props = LogicFuncProps<IdeMcpRpcReq, IdeMcpRpcResp>;

// info IDE 专属 server 的 id 前缀（强制，保证单向可见过滤）
const IDE_SERVER_PREFIX = 'ide.';

// info 宽松读取形状（渲染层传入的 IDE McpServerConfig）
type IdeMcpRecord = Record<string, unknown>;

// info 记录字段归一为字符串字典
const toRecord = (raw: unknown): Record<string, string> | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
};

// info 记录字段归一为去空字符串列表（工具启用/自动批准白名单）
const toStringList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  return raw.map(String).filter((name) => name.trim().length > 0);
};

// info IDE 形状配置 → 宿主 McpServerConfig（保存即信任，内存注册不落库）
const ideToHostConfig = (raw: IdeMcpRecord) => {
  const now = Date.now();
  const transport = String(raw.transport ?? 'stdio');
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    transport: (transport === 'http' ? 'streamableHttp' : transport) as 'stdio' | 'sse' | 'streamableHttp' | 'inMemory',
    command: typeof raw.command === 'string' ? raw.command : undefined,
    args: Array.isArray(raw.args) ? raw.args.map(String) : undefined,
    env: toRecord(raw.env),
    baseUrl: typeof raw.url === 'string' ? raw.url : undefined,
    headers: toRecord(raw.headers),
    autoStart: raw.autoStart !== false,
    // info 工具级配置透传：自动批准/禁用/强制审批白名单直接影响工具注册与审批
    autoApproveTools: toStringList(raw.autoApproveTools),
    disabledTools: toStringList(raw.disabledTools),
    disabledAutoApproveTools: toStringList(raw.disabledAutoApproveTools),
    isTrusted: true,
    sortOrder: 0,
    isActive: raw.enabled !== false,
    shareWithOpenclaw: false,
    timeout: typeof raw.timeout === 'number' ? raw.timeout : undefined,
    createdAt: now,
    updatedAt: now,
  };
};

/** /ide/mcp/rpc 入口：IDE 专属 MCP server 的连接/断开/删除/状态查询动作分发 */
export default async function (props: Props): Promise<IdeMcpRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const args = Array.isArray(body.args) ? body.args : [];
  if (!action) {
    return { ok: false, error: 'invalid-params' };
  }

  // info 延迟加载服务，规避 main ↔ nodeServer 静态循环依赖
  const [runtimeMod, adapterMod] = await Promise.all([
    import('../../../aiRuntime/mcp/McpClientRuntime'),
    import('../../../aiRuntime/mcp/McpToolAdapter'),
  ]);
  const McpClientRuntime = runtimeMod.McpClientRuntime;

  const str = (index: number): string => (typeof args[index] === 'string' ? (args[index] as string) : '');

  switch (action) {
    // info 连接 IDE 专属 server（校验 ide. 前缀；内存无配置时必须携带配置注册）
    case 'connect': {
      const raw = (args[1] ?? {}) as IdeMcpRecord;
      const serverId = str(0) || String(raw.id ?? '');
      if (!serverId.startsWith(IDE_SERVER_PREFIX)) {
        return { ok: false, error: 'IDE 专属 server id 必须以 "ide." 前缀开头' };
      }
      // info 内存配置仅存活于当前进程：未注册且未携带配置时无法连接（重启后由渲染层带配置重连）
      if (!McpClientRuntime.hasEphemeralServer(serverId) && Object.keys(raw).length === 0) {
        return { ok: false, error: 'missing-config' };
      }
      try {
        if (Object.keys(raw).length > 0) {
          McpClientRuntime.registerEphemeralServer(ideToHostConfig(raw) as Parameters<typeof McpClientRuntime.registerEphemeralServer>[0]);
        }
        const result = await McpClientRuntime.connect(serverId);
        if (result.status === 'connected') {
          await adapterMod.registerMcpTools(serverId);
          result.toolCount = McpClientRuntime.getTools(serverId).length;
        }
        return { ok: true, runtime: result };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }

    // info 断开 IDE 专属 server（先注销工具再断开，保留配置以便重连）
    case 'disconnect': {
      const serverId = str(0);
      if (!serverId.startsWith(IDE_SERVER_PREFIX)) {
        return { ok: false, error: '仅允许操作 IDE 专属 server' };
      }
      await adapterMod.unregisterMcpTools(serverId);
      await McpClientRuntime.disconnect(serverId);
      return { ok: true };
    }

    // info 删除 IDE 专属 server（先注销工具，再清理临时配置与托管实例）
    case 'remove': {
      const serverId = str(0);
      if (!serverId.startsWith(IDE_SERVER_PREFIX)) {
        return { ok: false, error: '仅允许操作 IDE 专属 server' };
      }
      await adapterMod.unregisterMcpTools(serverId);
      await McpClientRuntime.removeEphemeralServer(serverId);
      return { ok: true };
    }

    // info 查询指定 server 的运行时状态（IDE 专属 + 继承 server 均可查询）
    case 'statuses': {
      const ids = Array.isArray(args[0]) ? args[0].map(String) : [];
      const statuses = ids.map((id) => {
        const info = McpClientRuntime.getRuntimeInfo(id);
        return {
          id,
          status: info.status,
          error: info.error,
          toolCount: info.toolCount,
          tools: info.tools ?? [],
          // info 工具调用指标可选：无调用数据时不携带，保持旧字段兼容
          ...(info.toolMetrics ? { toolMetrics: info.toolMetrics } : {}),
        };
      });
      return { ok: true, statuses };
    }

    default:
      return { ok: false, error: `unknown-action:${action}` };
  }
}
