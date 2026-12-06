/**
 * gitEnvSanitizer — git 子进程环境隔离
 *
 * 根治问题：宿主进程从 IDE（VSCode/Trae 等）内启动时，进程环境被注入 IDE 会话专用的
 * git/终端交互变量（GIT_ASKPASS 指向 IDE 的 askpass 脚本、PAGER=more、VSCODE_GIT_* 等）。
 * 平台侧任何 git 子进程（市场源克隆、插件升级、workflow git 操作）全量透传这些变量时：
 *  1. git 会尝试经 IDE 的 askpass 弹凭证，IDE 会话外无法交互 → 克隆挂死或被安全策略拒绝
 *  2. 部分 git 包装实现（如沙箱化 git shim）对宿主注入的 GIT_ASKPASS/PAGER 直接报
 *     「not permitted without enabling allowUnsafeAskPass」安全错误，阻断一切 git 操作
 *
 * 正确语义：平台发起的 git 子进程应当以「独立进程」身份运行——剥离宿主 IDE 会话注入的
 * 交互类变量，保留用户全局配置（代理、身份等不在剥离清单内）。
 */

/** 宿主 IDE 会话注入、平台 git 子进程必须剥离的变量清单 */
const HOST_INJECTED_GIT_ENV_KEYS = [
  // IDE askpass 链（VSCode/Trae 系）：凭证弹窗挂在 IDE 会话上，平台进程外不可交互
  'GIT_ASKPASS',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'VSCODE_GIT_ASKPASS_NODE',
  'VSCODE_GIT_ASKPASS_MAIN',
  'VSCODE_GIT_ASKPASS_HANDLE',
  'VSCODE_GIT_ASKPASS_EXTRA_ARGS',
  'VSCODE_GIT_IPC_HANDLE',
  // 终端交互类：平台 git 操作无终端会话，分页器/编辑器提示会挂死或被安全策略拒绝
  'PAGER',
  'GIT_PAGER',
  'EDITOR',
  'VISUAL',
  'GIT_EDITOR',
  // IDE 会话终端提示开关：平台 git 操作需要独立的提示语义（交互克隆场景显式设置）
  'GIT_TERMINAL_PROMPT',
] as const;

/**
 * 构建平台 git 子进程的干净环境：宿主 env 剥离 IDE 会话注入变量后，叠加调用方的定向覆盖
 * （如代理变量）。剥离清单内的变量仅在「宿主值」上移除——若调用方覆盖里显式提供同名值
 * （如确需自定义 askpass），以调用方为准。
 *
 * @param overrides 调用方定向覆盖（如 resolveDownloadProxyEnvOverrides() 的代理注入）
 * @returns 可直接传给 simple-git .env() / child_process env 的环境对象
 */
export function buildGitChildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // process.env 值恒为 string（undefined 项已被 Node 过滤），保留其余全部变量
    env[key] = String(value);
  }
  for (const key of HOST_INJECTED_GIT_ENV_KEYS) {
    delete env[key];
  }
  return { ...env, ...overrides };
}
