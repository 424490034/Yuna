// info aiHelper 模块初始化入口
// info 负责初始化 Provider Extension 注册表等基础设施
// info 在 AiRuntimeCore 首次使用时调用（幂等操作）

import { initializeProviderExtensions } from './provider/extensions/index';

// info 初始化标志
let _aiHelperInitialized = false;

// info 初始化 aiHelper 模块（幂等操作）
// info 调用 initializeProviderExtensions 注册所有核心 + 应用级 ProviderExtension
export function initializeAiHelper(): void {
  if (_aiHelperInitialized) {
    return;
  }
  _aiHelperInitialized = true;

  // info 注册所有 Provider Extension（26 个：17 核心 + 9 应用）
  initializeProviderExtensions();
}

// info 重置初始化状态（测试或配置重载后使用）
export function resetAiHelper(): void {
  _aiHelperInitialized = false;
}
