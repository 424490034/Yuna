/* eslint-disable no-console */
import Store, { Options } from 'electron-store';
import { Server } from 'socket.io';
import { Express } from 'express';
import { createServer } from 'http';
import { BrowserWindow } from 'electron';
import { StoreStorageKey } from '../../../consts';
import { registerSocket } from '../utils/registerSocket';
import { StoreApi } from '../../../preload';
import {
  bindSocketWsToken,
  unbindSocketWsToken,
} from '../../remoteTerminal/securityCheck';
import { validateSession } from '../server/auth/sessionManager';
import { createWsToken, validateWsToken } from '../../remoteTerminal/wsTokenManager';
import { isAccessEnabled } from '../../remoteTerminal/accessConfig';

export const store = new Store<Record<StoreStorageKey, unknown>>({
  projectName: 'Yuna',
} as Options<Record<StoreStorageKey, unknown>>) as unknown as StoreApi;

// info Socket.IO 实例(全局单例,在 createSocketIo 完成后赋值)
let socketIoInstance: Server | null = null;

// info 获取 Socket.IO 实例(若未初始化返回 null)
export const getSocketIo = (): Server | null => {
  return socketIoInstance;
};

/** 解析 Cookie 头为键值对象 */
const parseCookies = (cookieHeader?: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(value);
  }
  return cookies;
};

/**
 * 远程终端自愈：握手 query 携带的 wsToken 缺失/失效，但会话 Cookie 有效且开关开启时，
 * 按会话补发新 WS token 并绑定到该 socket，避免旧 token 漂移导致 TOKEN_INVALID
 */
const autoIssueWsToken = (socket: import('socket.io').Socket): void => {
  const current = socket.handshake.query.wsToken as string | undefined;
  // 已携带有效 token 则无需处理
  if (validateWsToken(current).valid) {
    return;
  }
  // 开关关闭或会话无效时不补发
  if (!isAccessEnabled()) {
    return;
  }
  const session = validateSession(parseCookies(socket.handshake.headers.cookie).totp_session);
  if (!session.valid) {
    return;
  }
  const wsToken = createWsToken(session.session.bindId);
  bindSocketWsToken(socket.id, wsToken.token);
};

export const createSocketIo = async (
  app: Express,
  mainWindow: BrowserWindow,
) => {
  const server = createServer(app);

  const io = new Server(server, {
    cors: {
      origin: '*',
    },
  });

  // info 缓存实例供其他模块使用
  socketIoInstance = io;

  io.on('connection', async (socket) => {
    const {
      query: { main },
    } = socket.handshake;

    console.log('A user connected', socket.id, main);

    // 远程终端自愈：按会话 Cookie 补发 WS token（见 autoIssueWsToken 注释）
    autoIssueWsToken(socket);

    // 远程终端令牌刷新：客户端令牌失效时，将 status 补发的新 token 绑定到当前 socket（无需断开重连）
    socket.on('auth:updateToken', (payload: { wsToken?: string }) => {
      const result = validateWsToken(payload?.wsToken);
      if (result.valid) {
        bindSocketWsToken(socket.id, result.session.token);
      }
    });

    // 进行socket注册
    await registerSocket({
      store,
      socket,
      mainWindow,
    });

    // 处理客户端断开连接事件
    socket.on('disconnect', () => {
      console.log('A user disconnected');
      unbindSocketWsToken(socket.id);
    });
  });

  return Promise.resolve(server);
};
