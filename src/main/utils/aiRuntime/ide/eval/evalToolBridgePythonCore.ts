import type { EvalToolBridge } from './evalToolBridgeTypes';
import type { PythonToolHandler } from './pythonToolBridgeCore';

// 把 Eval 工具桥适配为 Python 工具处理函数
export function createEvalToolBridgePythonHandler(bridge: EvalToolBridge): PythonToolHandler {
  return async ({ name, args, signal }) => {
    const result = await bridge.call({ tool: name, args, signal });
    if (!result.ok) {
      throw new Error(`${result.code}: ${result.error}`);
    }
    return result.value;
  };
}
