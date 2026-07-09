import { BrowserWindow } from 'electron';
import { DefaultEventsMap } from 'socket.io';
import { Socket } from 'socket.io';
import { LogicStrategyPattern } from '../router/index';
import { NodeIPCServerUrl, SourceEnum } from '../consts/router';

import { StoreApi } from 'src/main/preload';

export type RegisterSocketProps = {
  store: StoreApi;
  socket: Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap>;
  mainWindow: BrowserWindow;
};

export const registerSocket = async (datas: RegisterSocketProps) => {
  const { socket } = datas;

  const registerKeys = Object.keys(NodeIPCServerUrl);

  registerKeys.map((registerKey) => {
    const key = registerKey as keyof typeof NodeIPCServerUrl;

    try {
      // info 非socket路由禁止注册
      if (NodeIPCServerUrl[key].indexOf('/socket/') === -1) {
        return;
      }

      return socket.on(NodeIPCServerUrl[key], async (data) => {
        const logic = LogicStrategyPattern[NodeIPCServerUrl[key]];
        const values = await (
          typeof logic === 'function'
            ? logic({
                ...datas,
                requestBody: data || {},
                source: SourceEnum.Socket,
                socket,
              })
            : undefined
        );

        if (values) {
          socket.emit(NodeIPCServerUrl[key], values);
        }
      });
    } catch {
      return socket.emit(NodeIPCServerUrl[key], 'error');
    }
  });
};
