// info 生命周期接口
// info 为需要资源初始化和清理的服务提供统一的生命周期管理
export interface ILifecycle {
  // info 初始化资源
  // info 在应用 ready 时调用，确保服务可用
  init(): Promise<void>;

  // info 销毁资源
  // info 在应用 before-quit 时调用，确保资源正确清理
  destroy(): Promise<void>;
}