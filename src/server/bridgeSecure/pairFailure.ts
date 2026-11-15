// 配对错误帧发送与失败次数处理

import type { PairErrorCode } from './frames';
import { pairErrorFrameSchema } from './frames';
import type { PairingCodeService } from './pairingCodeService';

/** 配对失败处理依赖 */
export interface PairFailureDeps {
  /** 发送文本帧 */
  sendText: (frame: object) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
  /** 配对码服务 */
  pairingCodes: PairingCodeService;
  /** 当前配对码 */
  code: string;
  /** 会话标识 */
  sessionId: string;
}

/** 发送已校验的配对错误帧 */
export const sendPairErrorFrame = (
  sendText: (frame: object) => void,
  frame: { code: PairErrorCode; attemptsRemaining?: number },
): void => {
  const payload = { type: 'pairError', ...frame };
  if (pairErrorFrameSchema.safeParse(payload).success) {
    sendText(payload);
  }
};

/** 发送错误帧并关闭会话 */
export const failPairSession = (
  sendText: (frame: object) => void,
  close: (reason: string) => void,
  code: PairErrorCode,
): void => {
  sendPairErrorFrame(sendText, { code });
  close(code);
};

/** 记录一次确认失败，返回是否允许重试 */
export const failPairRun = (deps: PairFailureDeps): boolean => {
  const remaining = deps.pairingCodes.recordAttemptFailure(
    deps.code,
    deps.sessionId,
  );
  if (remaining === null) {
    failPairSession(deps.sendText, deps.close, 'pairingFailed');
    return false;
  }
  if (remaining <= 0) {
    failPairSession(deps.sendText, deps.close, 'rateLimited');
    return false;
  }
  sendPairErrorFrame(deps.sendText, {
    code: 'codeMismatch',
    attemptsRemaining: remaining,
  });
  return true;
};
