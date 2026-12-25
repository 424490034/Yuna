/** DSH 客户端 UI 插槽引擎桥：向插件客户端模块图提供真实 SlotCore。 */

import {
  SlotCore,
  SlotOwnershipError,
  StaleAuthorizationError,
  apply,
  resolveSlotLabel,
  standardHookPropName,
} from '@deepseek-ai/dsh-client-ui-slots/src/client/index.ts';

export {
  SlotCore,
  SlotOwnershipError,
  StaleAuthorizationError,
  apply,
  resolveSlotLabel,
  standardHookPropName,
};

/** 宿主共享插槽核心单例，供插件客户端按官方模块名复用变更批处理与稳定快照。 */
let sharedSlotCore: SlotCore | null = null;

/** 读取或创建共享 SlotCore。 */
export function getDshUiSlotCore(): SlotCore {
  sharedSlotCore ??= new SlotCore();
  return sharedSlotCore;
}

/** 测试隔离：丢弃共享 SlotCore。 */
export function resetDshUiSlotCoreForTest(): void {
  sharedSlotCore = null;
}
