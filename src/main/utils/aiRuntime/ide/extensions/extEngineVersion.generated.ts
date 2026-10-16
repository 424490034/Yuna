/**
 * extEngineVersion.generated — 宿主 VS Code 引擎版本常量（生成产物，请勿手改）。
 *
 * 由 scripts/gen-ext-engine-version.mjs 读取扩展宿主依赖包 @codingame/monaco-vscode-api
 * 的 product 产物生成；依赖升级后由 postinstall 自动刷新，避免手写常量与宿主实际版本漂移。
 */

/** 扩展宿主实际运行的 VS Code 内核版本（engines.vscode 判定口径） */
export const HOST_VSCODE_ENGINE_VERSION = '1.138.0';

/** 对应的 VS Code 源码 commit（升级核对用） */
export const HOST_VSCODE_COMMIT = '7debcd0e2acdea1c52de81bf9ee1620444407dda';
