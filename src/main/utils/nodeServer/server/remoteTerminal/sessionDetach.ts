import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type { RemoteTerminalAttachBody, RemoteTerminalErrorResponse } from './types';

type SessionDetachProps = SocketFuncProps<RemoteTerminalAttachBody, { sessionId: string }>;

/** 分离 socket（不销毁会话，供布局切换重挂） */
export default async function (props: SessionDetachProps): Promise<{ sessionId: string } | RemoteTerminalErrorResponse> {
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
  remoteTerminalManager.detach(socket, sessionId);
  return { sessionId };
}
