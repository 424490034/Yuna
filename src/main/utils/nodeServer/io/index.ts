/* eslint-disable no-console */
import Store, { Options } from 'electron-store';
import { Server } from 'socket.io';
import { Express } from 'express';
import { createServer } from 'http';
import { BrowserWindow } from 'electron';
import { StoreStorageKey } from '../../../consts';
import { registerSocket } from '../utils/registerSocket';
import { StoreApi } from '../../../preload';

export const store = new Store<Record<StoreStorageKey, unknown>>({
  projectName: 'Yuna',
} as Options<Record<StoreStorageKey, unknown>>) as unknown as StoreApi;

// info Socket.IO 实例(全局单例,在 createSocketIo 完成后赋值)
let socketIoInstance: Server | null = null;

// info 获取 Socket.IO 实例(若未初始化返回 null)
export const getSocketIo = (): Server | null => {
  return socketIoInstance;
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

    // 处理客户端发送的自定义事件
    socket.on('chat message', (msg: string) => {
      io.emit('chat message', msg); // 广播消息给所有连接的客户端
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
    });
  });

  return Promise.resolve(server);
};
