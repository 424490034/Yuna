import { remoteTerminalManager } from '../../../remoteTerminal/manager';
import { checkRemoteTerminalAccess } from '../../../remoteTerminal/securityCheck';
import { SocketFuncProps } from '../../router';
import type {
  RemoteTerminalCreateBody,
  RemoteTerminalCreateResponse,
  RemoteTerminalErrorResponse,
} from './types';

type SessionCreateProps = SocketFuncProps<RemoteTerminalCreateBody, RemoteTerminalCreateResponse>;

/** 创建远程终端会话（socket 事件） */
export default async function (props: SessionCreateProps): Promise<RemoteTerminalCreateResponse | RemoteTerminalErrorResponse> {
  const { socket, requestBody } = props;

  // 安全校验：开关 + IP 白名单 + WS token
  const access = checkRemoteTerminalAccess(socket);
  if (!access.allowed) {
    const error: RemoteTerminalErrorResponse = {
      code: access.code,
      message: `Access denied: ${access.code}`,
    };
    return error;
  }

  const body = requestBody;
  return remoteTerminalManager.create(
    {
      cwd: body.cwd,
      cols: body.cols,
      rows: body.rows,
    },
    // 传入发起方 socket，创建后自动附着，保证输出回流
    socket,
  );
}
