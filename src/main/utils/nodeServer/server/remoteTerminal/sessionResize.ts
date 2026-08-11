import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type { RemoteTerminalResizeBody, RemoteTerminalErrorResponse } from './types';

type SessionResizeProps = SocketFuncProps<RemoteTerminalResizeBody, { sessionId: string; ok: boolean }>;

/** 调整终端尺寸 */
export default async function (props: SessionResizeProps): Promise<{ sessionId: string; ok: boolean } | RemoteTerminalErrorResponse> {
  const { socket, requestBody } = props;
  const access = checkRemoteTerminalAccess(socket);
  if (!access.allowed) {
    const error: RemoteTerminalErrorResponse = {
      code: access.code,
      message: `Access denied: ${access.code}`,
    };
    return error;
  }
  const { sessionId, cols, rows } = requestBody;
  const ok = remoteTerminalManager.resize({ sessionId, cols, rows });
  return { sessionId, ok };
}
