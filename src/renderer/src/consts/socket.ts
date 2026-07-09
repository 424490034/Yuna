export enum ReasonResult {
  TransportClose = 'transport close',
  IoServerDisconnect = 'io server disconnect',
  IoClientDisconnect = 'io client disconnect',
  PingTimeout = 'ping timeout',
  TransportError = 'transport error',
}

export const ReasonResultDict = {
  [ReasonResult.TransportClose]:
    '断开链接：连接被关闭(例如:用户失去连接，或者网络由WiFi切换到4G)',
  [ReasonResult.IoServerDisconnect]:
    '断开链接：服务器使用socket.disconnect()强制断开了套接字。',
  [ReasonResult.IoClientDisconnect]:
    '断开链接：使用socket.disconnect()手动断开socket。',
  [ReasonResult.PingTimeout]:
    '断开链接：服务器没有在pingInterval + pingTimeout范围内发送PING',
  [ReasonResult.TransportError]:
    '断开链接：连接遇到错误(例如:服务器在HTTP长轮询周期期间被杀死)',
};

export enum SocketSendKey {
  Connect = 'connect',
  Disconnect = 'disconnect',
  Error = 'error',
  ConnectError = 'connect-error',
  ConnectTimeout = 'connect-timeout',
  Reconnect = 'reconnect',
  ReconnectAttempt = 'reconnect-attempt',
  Reconnecting = 'reconnecting',
  ReconnectError = 'reconnect_error',
  ReconnectFailed = 'reconnect_failed',
  Ping = 'ping',
  Pong = 'pong',

  Message = 'message',
}

export const SocketSendKeyExplain = {
  [SocketSendKey.Connect]: '连接成功',
  [SocketSendKey.Disconnect]: '关闭连接',
  [SocketSendKey.Error]: '异常错误',
  [SocketSendKey.ConnectError]: '连接错误',
  [SocketSendKey.ConnectTimeout]: '连接超时',
  [SocketSendKey.Reconnect]: '重连成功',
  [SocketSendKey.ReconnectAttempt]: '尝试重连时触发',
  [SocketSendKey.Reconnecting]: '在尝试重新连接时触发',
  [SocketSendKey.ReconnectError]: '重连尝试错误',
  [SocketSendKey.ReconnectFailed]: '客户端不能重连时触发',
  [SocketSendKey.Ping]: '当一个ping被发送到服务器时触发',
  [SocketSendKey.Pong]: '当服务器收到pong时触发',
};
