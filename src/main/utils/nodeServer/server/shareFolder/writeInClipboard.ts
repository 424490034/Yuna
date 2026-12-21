import { clipboard } from 'electron';
import { LogicFuncProps } from '../../publicRouter';
import { electronLog, errorLogger } from '../../../logger';
import { sendNotification } from '../../../ElectronNotification';

type ShareFolderWriteInClipboardRequest = {
  text: string;
};

type WriteInClipboardProps = LogicFuncProps<
  void,
  ShareFolderWriteInClipboardRequest
>;

export default async function (requestData: WriteInClipboardProps) {
  const {
    requestBody: {
      body: { text },
    },
  } = requestData;

  try {
    if (text && typeof text === 'string') {
      await clipboard.writeText(text);
      electronLog.info(`写入剪切板成功: ${text}`);
      sendNotification({
        title: '写入剪切板成功',
        body: '您有一条外部文本已成功写入剪贴板',
      });
    }
    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
