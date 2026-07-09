// info 内置 MCP Server 类型定义
// info 用于区分进程内自研 server 与用户自定义 server,并提供统一的元数据与工厂契约

// info 内置 server 稳定标识(用于持久层 builtinId、registry 索引、transport 路由)
export type BuiltinId =
  | 'builtin.filesystem'
  | 'builtin.sequentialthinking'
  | 'builtin.fetch'
  | 'builtin.memory';

// info 内置 server 工厂契约:从全局设置读取参数并构造 McpServer 实例
export interface BuiltinServerDef {
  // info 稳定标识(持久层 builtinId,seed 去重用)
  builtinId: BuiltinId;
  // info 工具命名空间名(用于 mcp__{name}__{tool})
  name: string;
  // info 中文展示名
  displayName: string;
  // info 描述
  description: string;
  // info 传输类型固定为进程内
  transport: 'inMemory';
  // info 内置恒自动连接
  autoStart: true;
  // info 默认自动批准工具白名单(读操作,seed 时写入配置行)
  defaultAutoApproveTools: string[];
  // info 工厂:构造并返回 McpServer 实例(已注册工具)
  factory: () => Promise<import('@modelcontextprotocol/sdk/server/mcp.js').McpServer>;
}

// info 内置 seed 数据(纯数据,供持久层 seed,不含 factory,避免循环依赖)
export interface BuiltinSeedRow {
  // info 稳定标识
  builtinId: BuiltinId;
  // info 持久层 serverId(确定性,便于 seed 幂等)
  serverId: string;
  // info 工具命名空间名
  name: string;
  // info 中文展示名
  displayName: string;
  // info 自动批准工具白名单
  autoApproveTools: string[];
}

