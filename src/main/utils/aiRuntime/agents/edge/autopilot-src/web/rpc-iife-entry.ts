/**
 * AutoPilot RPC IIFE 入口 — 由 scripts/bundle-autopilot-iife.mjs 打包为
 * resources/autopilot-v2-web-rpc.js，注入 WebView 后自动挂载 window.__ap_rpc__。
 *
 * 注入时机由主进程 AutoPilotBridge.injectIIFE 控制（页面加载完成后注入），
 * 本入口仅负责调用 createAutoPilotRpc()，其内部幂等保护可容忍重复注入。
 */
import { createAutoPilotRpc } from "./rpc/index.js";

// info 注入失败时输出错误日志，便于主进程排查
try {
  createAutoPilotRpc();
} catch (err) {
  console.error("[AutoPilot RPC] 注入失败:", err);
}
