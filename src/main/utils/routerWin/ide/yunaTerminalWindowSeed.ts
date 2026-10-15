// info 独立终端窗口的打开参数构造与复用刷新判定（纯函数，无 electron 依赖，便于单测）
// info 独立终端窗口自身不持有工作区身份（不登记窗口根），其缺省 cwd 由调用方窗口根经
// info URL query projectPath 传入；窗口复用命中时不重新加载 URL，故需额外推送刷新

/** 独立终端窗口 URL 参数：终端窗口标记 + 可选起始页 + 调用方工作区根 */
export function buildTerminalWindowExtraParams(
  callerRoot: string | null,
  startPage?: boolean,
): Record<string, string> {
  const params: Record<string, string> = { terminalWindow: '1' };
  if (startPage) {
    params.startPage = '1';
  }
  if (callerRoot) {
    params.projectPath = callerRoot;
  }
  return params;
}

/**
 * 判定复用命中（聚焦已有终端窗口）时需推送的工作区根。
 * 说明：窗口打开参数只在建窗时经 URL 生效，聚焦分支不会重新加载页面，
 * 必须显式推送最新根，否则调用方切换项目后新建终端仍落旧项目。
 * @param result 窗口打开结果（focused=复用命中，created=新建）
 * @param callerRoot 调用方窗口工作区根
 * @returns 需推送的工作区根；无需推送时返回 null
 */
export function resolveTerminalFocusPushRoot(
  result: 'focused' | 'created',
  callerRoot: string | null,
): string | null {
  if (result !== 'focused' || !callerRoot) {
    return null;
  }
  return callerRoot;
}
