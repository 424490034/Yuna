import { shell } from 'electron';
import { isExistFile } from '../../../node/utils';
import { LogicFuncProps } from '../../router';

export type DesktopOpenFileRequest = {
  path: string;
};

type DesktopOpenFileProps = LogicFuncProps<void, DesktopOpenFileRequest>;

export default async (props: DesktopOpenFileProps) => {
  const {
    requestBody: {
      body: { path },
    },
  } = props;

  if (!path) throw '文件路径未传入';

  const normalizedPath = path.replaceAll('/', '\\');
  if (!isExistFile(normalizedPath)) throw '文件路径不存在';

  shell.openPath(normalizedPath);

  return 'success';
};
