/**
 * osaBindingGuard — 工作区删除保护：删除/关闭前查 osa-server 的绑定反查接口
 *
 * 硬拦截语义：被 Super Agent 助手绑定的工作区，删除（移除最近列表 / 清空 / 关闭工作区）
 * 一律拒绝，返回 {ok:false, error:'bound-by-bots', bots:[{id,name}]}，由调用方提示
 * 「先在 Super Agent 里解绑」。osa-server 不在（独立 IDE）时放行——没有绑定数据源就不拦。
 */

import { ideBridgeToken } from './osaIdeBridge';

/** 归一化（与 osa 侧 normalize_path / osaIdeBridge normPath 同口径） */
export function normPath(p: string): string {
  const s = String(p || '').trim().replace(/\//g, '\\').replace(/[\\/]+$/, '');
  return s.length >= 2 && s.charCodeAt(1) === 58 /* ':' */ ? s[0].toUpperCase() + s.slice(1) : s;
}

/** osa-server 端口（osaServerHost 回填；未启动为 null） */
function osaPort(): number | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 避免与 osaServerHost 循环依赖，动态取
    const { osaServerPort } = require('../../osa/serverHost/osaServerHost') as {
      osaServerPort: () => number | null;
    };
    return osaServerPort();
  } catch {
    return null;
  }
}

export type OsaBinding = { id: number; name: string };

/**
 * 查一个路径被哪些 SA 助手绑定。osa-server 不可达时返回 null（放行，无法判断）。
 * @param path 工作区绝对路径
 * @param timeoutMs 超时（默认 800ms：删除是交互动作，不能久等）
 */
export async function botsBoundTo(path: string, timeoutMs = 800): Promise<OsaBinding[] | null> {
  const port = osaPort();
  const token = ideBridgeToken();
  if (!port || !token) {
    return null;
  }
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/workspaces/bindings?path=${encodeURIComponent(normPath(path))}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'x-osa-bridge': token },
    });
    if (!r.ok) {
      return null;
    }
    const j = (await r.json().catch(() => null)) as { bots?: OsaBinding[] } | null;
    return Array.isArray(j?.bots) ? j.bots : [];
  } catch {
    return null;
  }
}

/** 硬拦截判定：绑定了助手 → 返回名单；查不到/没绑 → null */
export async function bindingBlock(path: string): Promise<OsaBinding[] | null> {
  const bots = await botsBoundTo(path);
  return bots && bots.length > 0 ? bots : null;
}
