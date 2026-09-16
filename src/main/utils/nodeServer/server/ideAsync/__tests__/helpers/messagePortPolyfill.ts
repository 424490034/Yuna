/**
 * jest jsdom 环境缺少 MessagePort 全局（undici 7 顶层加载依赖，生产主进程 Node 15+ 自带）。
 * 作为 side-effect import 置于测试文件 import 首位，确保先于 workspaceRpc 依赖链执行。
 */

(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
