import { IpcMainKey } from '../../../consts';
import { LogicFuncProps } from '../router';

type RequestBody = {
  message: string;
};

type MessageTestProps = LogicFuncProps<void, RequestBody>;

export default async ({
  requestBody: {
    body: { message },
  },
  mainWindow,
}: MessageTestProps) => {
  mainWindow.webContents.send(
    IpcMainKey.NodeSocketMessage,
    `你好客户端, ${message}`,
  );

  return `你好客户端, ${message}`;
};
