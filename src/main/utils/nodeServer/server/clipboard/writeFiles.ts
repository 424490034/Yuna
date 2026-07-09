import fs from 'node:fs';
import { writeClipboardFiles } from '../../../native/clipboard';
import { LogicFuncProps } from '../../router';

type WriteFilesRequest = {
  files: string[];
};

export type WriteFilesResponse = {
  success: boolean;
  validTotal: number;
  invalidTotal: number;
};

export default async function (
  requestData: LogicFuncProps<WriteFilesRequest, WriteFilesResponse>,
) {
  const { files } = requestData.requestBody.body;
  if (!files || !Array.isArray(files)) {
    throw new Error('Invalid files array');
  }

  const validFiles = files.filter((filePath) => fs.existsSync(filePath));

  if (!validFiles.length) {
    throw new Error('文件已全部失效，无法回放');
  }

  return {
    success: writeClipboardFiles(validFiles),
    validTotal: validFiles.length,
    invalidTotal: files.length - validFiles.length,
  };
}
