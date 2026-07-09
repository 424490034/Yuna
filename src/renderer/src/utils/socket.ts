import io, { ManagerOptions, Socket, SocketOptions } from 'socket.io-client';
import { DisconnectDescription } from 'socket.io-client';
import {
  ReasonResult,
  ReasonResultDict,
  SocketSendKey,
} from '../consts/socket';

type ListenProps<T> = {
  monitorName: string;
  callback: (data: T) => void;
};

export type Error = {
  cause?: unknown;
};

type WebSocketIoProps = {
  src?: string;
  // 连接成功
  onSuccess?: (socket: Socket) => void;
  // 错误
  onError?: (err: Error) => void;
  // 断开连接
  onDisConnect?: (
    reason: Socket.DisconnectReason,
    reasonDict: string,
    description?: DisconnectDescription,
  ) => void;
  // 连接错误
  onConnectError?: () => void;
  // 连接超时
  onConnectTimeout?: () => void;
  // 重连成功
  onReconnect?: (attemptNumber: number) => void;
  // 尝试重连时触发
  onReconnectAttempt?: (attemptNumber: number) => void;
  // 在尝试重新连接时触发
  onReconnecting?: (attemptNumber: number) => void;
  // 重连尝试错误
  onReconnectError?: () => void;
  // 客户端不能重连时触发
  onReconnectFailed?: () => void;
  // 当一个ping被发送到服务器时触发
  onPing?: () => void;
  // 当服务器收到pong时触发
  onPong?: (data: number) => void;
  options?: Partial<ManagerOptions & SocketOptions>;
  // p2p系统对个人通信
  onP2P?: (data: unknown) => void;
};

const host =
  (process as unknown as NodeJS.Process).env.NODE_ENV === 'development'
    ? 13114
    : 14520;

export class WebSocketIo {
  src: string;

  socket: Socket;

  connect?: (socket: Socket) => void;

  error?: (err: Error) => void;

  disConnect?: (
    reason: Socket.DisconnectReason,
    reasonDict: string,
    description?: DisconnectDescription,
  ) => void;

  p2p?: (data: unknown) => void;

  constructor({
    src = `http://localhost:${host}`,
    options = {},
    onError,
    onSuccess,
    onDisConnect,
    onConnectError,
    onConnectTimeout,
    onReconnect,
    onReconnectAttempt,
    onReconnecting,
    onReconnectError,
    onReconnectFailed,
    onPing,
    onPong,
    onP2P,
  }: WebSocketIoProps) {
    this.src = src;
    this.socket = io(src, {
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionAttempts: 1000000000000,
      reconnectionDelayMax: 5000,
      query: {
        main: 'electron',
      },
      ...options,
    });

    this.connect = onSuccess;

    this.disConnect = onDisConnect;

    this.error = onError;

    this.p2p = onP2P;

    this.socket.on(SocketSendKey.Connect, this.success);

    this.socket.on(SocketSendKey.Disconnect, this.onDisConnect);

    this.socket.on(SocketSendKey.Error, this.onError);

    if (onConnectError) {
      this.socket.on(SocketSendKey.ConnectError, onConnectError);
    }

    if (onConnectTimeout) {
      this.socket.on(SocketSendKey.ConnectTimeout, onConnectTimeout);
    }

    if (onReconnect) {
      this.socket.on(SocketSendKey.Reconnect, onReconnect);
    }

    if (onReconnectAttempt) {
      this.socket.on(SocketSendKey.ReconnectAttempt, onReconnectAttempt);
    }

    if (onReconnecting) {
      this.socket.on(SocketSendKey.Reconnecting, onReconnecting);
    }

    if (onReconnectError) {
      this.socket.on(SocketSendKey.ReconnectError, onReconnectError);
    }

    if (onReconnectFailed) {
      this.socket.on(SocketSendKey.ReconnectFailed, onReconnectFailed);
    }

    if (onPing) {
      this.socket.on(SocketSendKey.Ping, onPing);
    }

    if (onPong) {
      this.socket.on(SocketSendKey.Pong, onPong);
    }
  }

  listen = <T>({ monitorName, callback }: ListenProps<T>) => {
    this.socket?.on(monitorName, callback);
  };

  public success = () => {
    const { p2p } = this;

    const id = this.socket.id as string;

    this?.connect?.(this.socket as Socket);

    // 监听自身 id 以实现 p2p 通讯
    this.socket.on(id, (msg: string) => {
      p2p?.(msg);
    });
  };

  public onError = (err: Error) => {
    this?.error?.(err);
  };

  public onDisConnect = (
    reason: Socket.DisconnectReason,
    description?: DisconnectDescription,
  ) => {
    const resultDict = ReasonResultDict[reason as ReasonResult];

    this?.disConnect?.(reason, resultDict, description);
  };

  public replaceConnectCallback = (func: (socket: Socket) => void) => {
    this.connect = func;
  };

  public replaceErrorCallback = (func: (err?: Error) => void) => {
    this.error = func;
  };

  public replaceDisConnectCallback = (
    func: (
      reason: Socket.DisconnectReason,
      reasonDict: string,
      description?: DisconnectDescription,
    ) => void,
  ) => {
    this.disConnect = func;
  };

  onPong = (func: (data: number) => void) => {
    // 当服务器收到pong时触发
    this.socket.on('pong', func);
  };

  emit = <T>(monitorName: string, data: T) => {
    this.socket.emit(monitorName, JSON.stringify(data));
  };
}
