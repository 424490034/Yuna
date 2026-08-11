import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type { RemoteTerminalWriteBody, RemoteTerminalErrorResponse } from './types';

type SessionWriteProps = SocketFuncProps<RemoteTerminalWriteBody, { sessionId: string; ok: boolean }>;

/** 写入终端输入 */
export default async function (props: SessionWriteProps): Promise<{ sessionId: string; ok: boolean } | RemoteTerminalErrorResponse> {
  const { socket, requestBody } = props;
  const access = checkRemoteTerminalAccess(socket);
  if (!access.allowed) {
    const error: RemoteTerminalErrorResponse = {
      code: access.code,
      message: `Access denied: ${access.code}`,
    };
    return error;
  }
  const { sessionId, data } = requestBody;
  const ok = remoteTerminalManager.input({ sessionId, data });
  return { sessionId, ok };
}
