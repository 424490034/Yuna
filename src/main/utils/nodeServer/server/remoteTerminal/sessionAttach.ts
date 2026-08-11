import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type { RemoteTerminalAttachBody, RemoteTerminalErrorResponse } from './types';

type SessionAttachProps = SocketFuncProps<RemoteTerminalAttachBody, { sessionId: string }>;

/** 附着 socket 到会话（布局切换重挂，回放缓冲快照） */
export default async function (props: SessionAttachProps): Promise<{ sessionId: string } | RemoteTerminalErrorResponse> {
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
  remoteTerminalManager.attach(socket, sessionId);
  return { sessionId };
}
