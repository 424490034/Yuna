// info 文件夹指定后缀扫描
import path from 'path';
import {
  isExistFolder,
  isStatFolder,
  readDirectoryRecursivelySync,
} from '../../../node/utils';
import { LogicFuncProps } from '../../router';

export type FileScanRequest = {
  fileType: string; // info 文件扫描格式 'jpg,png'
  folderPath: string; // info 文件夹路径
  maxDepth?: number; // info 文件最大深度
};

export type FileScanResponse = {
  files: string[];
};

type FileScanProps = LogicFuncProps<FileScanResponse, FileScanRequest>;

export default async function (requestData: FileScanProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { fileType, folderPath, maxDepth = 0 } = body;

  const isHave = await isExistFolder(folderPath);

  if (!isHave) {
    throw '传入路径不存在';
  }

  // info folderPath 判断是否为文件 如果为文件则扫描文件所在文件夹

  const isFolder = await isStatFolder(folderPath);

  if (!isFolder) {
    const dirPath = path.dirname(folderPath);
    const types = fileType
      .split(',')
      .map((item: string) => (item.indexOf('.') !== -1 ? item : `.${item}`));

    const files = await readDirectoryRecursivelySync(dirPath, maxDepth);

    // info 过滤出所有 符合规范 文件
    const filterFiles: string[] = files.filter(
      (file) => types.indexOf(path.extname(file)) !== -1,
    );

    return {
      files: filterFiles,
    };
  }
  const types = fileType
    .split(',')
    .map((item: string) => (item.indexOf('.') !== -1 ? item : `.${item}`));

  const files = await readDirectoryRecursivelySync(folderPath, maxDepth);

  // info 过滤出所有 符合规范 文件
  const filterFiles: string[] = files.filter(
    (file) => types.indexOf(path.extname(file)) !== -1,
  );

  return {
    files: filterFiles,
  };
}
