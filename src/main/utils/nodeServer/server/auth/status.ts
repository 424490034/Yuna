import { getStatus } from './totpManager';
import { validateSession } from './sessionManager';
import { createWsToken } from '../../../remoteTerminal/wsTokenManager';
import { isAccessEnabled } from '../../../remoteTerminal/accessConfig';
import { LogicFuncProps } from '../../router';

/** 状态查询响应类型 */
export type TotpStatusResponse = {
  hasActiveBinds: boolean;
  totalBinds: number;
  /** 当前请求是否已通过 TOTP 验证（存在有效 totp_session Cookie） */
  sessionValid: boolean;
  /** 会话有效且远程终端开关开启时，随状态颁发的新 WS token（页面加载自动刷新，避免旧 token 失效卡死） */
  wsToken?: string;
  /** WS token 过期时间 */
  wsTokenExpiresAt?: number;
};

type TotpStatusProps = LogicFuncProps<unknown, TotpStatusResponse>;

/** 查询 TOTP 状态（含当前会话有效性与新鲜 WS token） */
export default async function ({
  requestBody: req,
}: TotpStatusProps): Promise<TotpStatusResponse> {
  // 校验 httpOnly totp_session Cookie（前端无法读取 httpOnly Cookie，需由服务端判定）
  const token = (req as { cookies?: { totp_session?: string } }).cookies?.totp_session;
  const session = validateSession(token);

  const response: TotpStatusResponse = {
    ...getStatus(),
    sessionValid: session.valid,
  };

  // 会话有效且开关开启时颁发新鲜 WS token：会话 Cookie（身份凭证）与 wsToken（终端能力凭证）
  // 生命周期不同步，旧 token 失效后门禁因 sessionValid 仍为 true 而跳过验证，导致 TOKEN_INVALID
  if (session.valid && isAccessEnabled()) {
    const wsToken = createWsToken(session.session.bindId);
    response.wsToken = wsToken.token;
    response.wsTokenExpiresAt = wsToken.expiresAt;
  }

  return response;
}
