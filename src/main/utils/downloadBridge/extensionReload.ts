// info 下载扩展重载请求出口：桥接服务启动时注册实际发送器，能力侧只依赖本轻量模块
// info 扩展升级写入新文件后调用，Chrome 才会立即加载新版本（否则要等浏览器重启）

/** 实际发送器（返回送达的连接数；桥接服务未启动时为 null） */
let reloadSender: (() => number) | null = null;

/** 注册扩展重载发送器（桥接服务生命周期内有效） */
export function registerExtensionReloadSender(sender: (() => number) | null): void {
  reloadSender = sender;
}

/** 请求所有已连接的扩展重载自身；返回送达数（无连接时为 0） */
export function requestDownloadExtensionReload(): number {
  return reloadSender?.() ?? 0;
}
