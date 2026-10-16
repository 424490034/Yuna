// info ACP 客户端能力协商：声明本端实际处理的反向 RPC 能力
// info terminal 全量声明；fs 读写保持关闭（本端不实现 fs 反向 RPC）；session.configOptions 声明支持

// info fs 能力形状（ACP wire 字段：readTextFile/writeTextFile）
export interface ClientFsCapability {
  // info 是否支持 fs/read_text_file 反向 RPC
  readTextFile: boolean;
  // info 是否支持 fs/write_text_file 反向 RPC
  writeTextFile: boolean;
}

// info session 能力形状（声明 configOptions 支持，避免严格能力门控的 CLI 隐去配置项）
export interface ClientSessionCapability {
  // info 配置项能力声明（空对象即声明支持）
  configOptions: Record<string, unknown>;
}

// info 客户端能力（ACP initialize clientCapabilities 形状）
export interface ClientCapabilities {
  // info 文件委托能力
  fs: ClientFsCapability;
  // info 终端委托能力
  terminal: boolean;
  // info 会话能力
  session: ClientSessionCapability;
}

// info 协商客户端能力：terminal 全量声明；fs 关闭；session.configOptions 声明支持
export function negotiateClientCapabilities(): ClientCapabilities {
  return {
    fs: { readTextFile: false, writeTextFile: false },
    terminal: true,
    session: { configOptions: {} },
  };
}
