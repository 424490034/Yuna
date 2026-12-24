// info 模型桥测试工具：仅测试入口导出内部状态复位与选中模型写入
import {
  resetYunaModelBridgeForTests as resetBridgeState,
  setYunaModelBridgeSelectionForTests,
} from '../../../../../../packages/agent-chat/src/runtime/modelBridgeCore';
import { resetYunaModelRefreshForTests } from '../../../../../../packages/agent-chat/src/runtime/modelBridgeRefresh';

// info 复位桥状态与共享订阅/去抖，避免用例间串扰
export function resetYunaModelBridgeForTests(): void {
  resetYunaModelRefreshForTests();
  resetBridgeState();
}

export { setYunaModelBridgeSelectionForTests };

