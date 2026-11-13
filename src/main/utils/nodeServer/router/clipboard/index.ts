import { NodeIPCServerUrl } from '../../consts/router';
import getClipboardHistory from '../../server/clipboard/history';
import replayClipboard from '../../server/clipboard/replay';
import readClipboardFilePaths from '../../server/ideAsync/clipboardFilePathsRpc';
import writeClipboardFilePaths from '../../server/ideAsync/clipboardWriteFilePathsRpc';
import writeClipboardFiles from '../../server/clipboard/writeFiles';
import writeClipboardImage from '../../server/clipboard/writeImage';

export const clipboardRouter = {
  [NodeIPCServerUrl.ClipboardHistory]: getClipboardHistory,
  [NodeIPCServerUrl.ClipboardReplay]: replayClipboard,
  [NodeIPCServerUrl.ClipboardReadFilePaths]: readClipboardFilePaths,
  [NodeIPCServerUrl.ClipboardWriteFilePaths]: writeClipboardFilePaths,
  [NodeIPCServerUrl.ClipboardWriteFiles]: writeClipboardFiles,
  [NodeIPCServerUrl.ClipboardWriteImage]: writeClipboardImage,
};
