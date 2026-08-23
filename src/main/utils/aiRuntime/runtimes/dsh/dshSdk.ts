// info dsh (DeepSeek Harness) 客户端 SDK 的唯一运行时入口
// info @deepseek-ai/dsh-sdk-client 为 ESM-only 包，主进程 bundle 为 CJS，
// info 静态 import/require 会在运行时抛错；原生动态 import() 会被打包器保留，
// info 可正确加载 ESM 入口（其余模块仅可用 import type）

// info 动态加载 dsh 客户端 SDK
export function loadDshSdk() {
  return import('@deepseek-ai/dsh-sdk-client');
}

// info 动态加载 dsh 协议包（bridge 侧信道依赖 JsonRpcLineTransport）
export function loadDshSdkProtocol() {
  return import('@deepseek-ai/dsh-sdk-protocol');
}
