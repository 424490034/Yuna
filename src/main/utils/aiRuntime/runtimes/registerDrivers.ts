// info 运行时驱动注册入口
// info 在主进程启动时调用，将所有 runtime 驱动注册到全局 registry
// info 新增 runtime（如 dsh）时在此追加注册即可，服务层无需改动

import { runtimeDriverRegistry } from './registry';
import { ClaudeCodeAgentSessionDriver } from './claudeCode/ClaudeCodeAgentSessionDriver';
import { DshRuntimeDriver } from './dsh/DshRuntimeDriver';

// info 是否已注册标记（防止重复注册）
let registered = false;

// info 注册全部运行时驱动
export function registerRuntimeDrivers(): void {
  if (registered) return;
  registered = true;

  // info 注册 ClaudeCode 运行时
  runtimeDriverRegistry.register(new ClaudeCodeAgentSessionDriver());

  // info 注册 DSH（DeepSeek Harness）运行时
  runtimeDriverRegistry.register(new DshRuntimeDriver());
}
