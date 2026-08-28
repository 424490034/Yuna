// info frameIdRewrite：入站 CDP 事件主 frame id 改写纯函数（供 edgeViewGroup 与测试复用，零依赖）
// info 背景：Playwright 假设主 frame id == target id，组桥接层须把 Electron 真实主 frame id
// info 改写为 tabId。改写字段：顶层 frameId、frame.id、frame.parentId、context.auxData.frameId。
// info 性能：高频页面域事件（Network/Runtime/CSS）每次深拷贝成本高；此处先快速路径判断
// info 是否含待改写引用，未命中原样返回（零拷贝），命中才按需定向浅克隆对应对象路径。

// info 判断事件参数是否含需改写的 frame 引用
// info @param p CDP 事件参数
// info @param realFrameId Electron 真实主 frame id
// info @returns 是否命中任一待改写字段
export function hasFrameRewriteHit(
  p: Record<string, unknown>,
  realFrameId: string,
): boolean {
  if (typeof p.frameId === 'string' && p.frameId === realFrameId) {
    return true;
  }
  const frame = p.frame as Record<string, unknown> | undefined;
  if (
    frame &&
    (frame.id === realFrameId || frame.parentId === realFrameId)
  ) {
    return true;
  }
  const context = p.context as Record<string, unknown> | undefined;
  const auxData = context?.auxData as Record<string, unknown> | undefined;
  return !!auxData && auxData.frameId === realFrameId;
}

// info 改写入站事件参数中的主 frame id（tabId）
// info @param tabId 视图 id（Playwright 侧主 frame id 的替代值）
// info @param realFrameId Electron 真实主 frame id
// info @param params CDP 事件原始参数（不修改原始对象）
// info @returns 改写后的参数副本；无待改写字段时原样返回同一引用
export function rewriteInboundEventParams(
  tabId: string,
  realFrameId: string,
  params: unknown,
): unknown {
  if (!params || typeof params !== 'object') {
    return params;
  }
  const p = params as Record<string, unknown>;
  if (!hasFrameRewriteHit(p, realFrameId)) {
    return p;
  }

  // info 定向浅克隆：仅克隆含改写字段的对象路径，其余字段共享引用（Electron 事件对象 emit 后不突变）
  let out: Record<string, unknown> | undefined;
  if (typeof p.frameId === 'string' && p.frameId === realFrameId) {
    out = { ...p };
    out.frameId = tabId;
  }
  const frame = p.frame as Record<string, unknown> | undefined;
  if (frame && (frame.id === realFrameId || frame.parentId === realFrameId)) {
    const f = { ...frame } as Record<string, unknown>;
    if (f.id === realFrameId) {
      f.id = tabId;
    }
    if (f.parentId === realFrameId) {
      f.parentId = tabId;
    }
    out = out ?? { ...p };
    out.frame = f;
  }
  const context = p.context as Record<string, unknown> | undefined;
  const auxData = context?.auxData as Record<string, unknown> | undefined;
  if (auxData && auxData.frameId === realFrameId) {
    const c = { ...context } as Record<string, unknown>;
    c.auxData = { ...auxData, frameId: tabId };
    out = out ?? { ...p };
    out.context = c;
  }
  return out ?? p;
}
