import { openFileInFolder } from '../../../../../ipcRenderer';
import { LogicFuncProps } from '../../../router';

export type OpenExplorerRequest = {
  path: string;
  select?: boolean;
};

type OpenExplorerProps = LogicFuncProps<void, OpenExplorerRequest>;

export default async function (requestData: OpenExplorerProps) {
  const {
    requestBody: {
      body: { path, select = true },
    },
  } = requestData;

  // info 判断id 并 埋点
  if (path) {
    await openFileInFolder(path.replaceAll('/', '\\'), select);

    return 'success';
  }
  throw '文件路径未传入';
}
