import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type { RemoteTerminalAttachBody, RemoteTerminalErrorResponse } from './types';

type SessionCloseProps = SocketFuncProps<RemoteTerminalAttachBody, { sessionId: string; ok: boolean }>;

/** 关闭会话并释放资源 */
export default async function (props: SessionCloseProps): Promise<{ sessionId: string; ok: boolean } | RemoteTerminalErrorResponse> {
  const { socket, requestBody } = props;
  const access = checkRemoteTerminalAccess(socket);
  if (!access.allowed) {
    const error: RemoteTerminalErrorResponse = {
      code: access.code,
      message: `Access denied: ${access.code}`,
    };
    return error;
  }
  const { sessionId } = requestBody;
  const ok = remoteTerminalManager.close(sessionId);
  return { sessionId, ok };
}
