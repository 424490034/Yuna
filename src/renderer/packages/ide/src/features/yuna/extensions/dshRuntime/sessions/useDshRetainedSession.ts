/** Composer 使用的真实 IDE 线程 retain 生命周期绑定。 */
import { useEffect, useState } from 'react';
import { dshRetainedSessionService } from './dshRetainedSessionService';
import type {
  DshSessionReference, DshSessionReferenceSource,
} from './dshSessionScopeTypes';

/** 在会话或来源变化时释放旧引用，并把失效引用从 UI 状态中移除。 */
export function useDshRetainedSession(
  sessionId: string | undefined,
  source: DshSessionReferenceSource,
): DshSessionReference | undefined {
  const [reference, setReference] = useState<DshSessionReference>();

  useEffect(() => {
    if (sessionId === undefined || sessionId.length === 0 || !dshRetainedSessionService.isAvailable()) {
      setReference(undefined);
      return;
    }
    let current: DshSessionReference;
    try {
      current = dshRetainedSessionService.retain(sessionId, { source });
    } catch (error) {
      console.error(`[dsh-session] failed to retain IDE thread "${sessionId}"`, error);
      setReference(undefined);
      return;
    }
    setReference(current);
    let active = true;
    void current.ready.catch(() => { if (active) setReference(undefined); });
    return (): void => {
      active = false;
      // 卸载和线程切换都走官方幂等 release；旧 binding 随后立即不可访问。
      current.release();
      setReference(undefined);
    };
  }, [sessionId, source]);

  return reference;
}
