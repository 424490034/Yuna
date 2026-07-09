import fs from 'fs';
import { LogicFuncProps } from '../../router';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { resolveSafeSharedPath, verifySharedFileDownloadSignature } from './sharedFilePath';

/** 获取查询字符串参数 */
const pickQueryString = (value: unknown) => (typeof value === 'string' ? value : undefined);

type DLNARemoteSharedFileDownloadProps = LogicFuncProps<never, string>;

/** 下载签名共享文件 */
export default async function dlnaRemoteSharedFileDownload({ requestBody: req, responseBody: res }: DLNARemoteSharedFileDownloadProps) {
  const shareFolderId = Number(pickQueryString(req.query.shareFolderId));
  const filePath = pickQueryString(req.query.path);
  const sig = pickQueryString(req.query.sig);
  const exp = pickQueryString(req.query.exp);

  if (!Number.isInteger(shareFolderId) || !filePath || !verifySharedFileDownloadSignature(shareFolderId, filePath, sig, exp)) {
    res.status(403).send('FORBIDDEN');
    return;
  }

  const targetFolder = await ShareFolderStore.detail({ id: shareFolderId });
  if (!targetFolder || targetFolder.status !== TaskStatusKeys.Open) {
    res.status(404).send('NOT_FOUND');
    return;
  }

  let targetPath = '';
  try {
    const safeFile = resolveSafeSharedPath(targetFolder.sharePath, filePath);
    const fileStat = fs.statSync(safeFile.targetPath);
    if (!fileStat.isFile()) {
      res.status(404).send('NOT_FOUND');
      return;
    }
    targetPath = safeFile.targetPath;
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_PATH') {
      res.status(403).send('FORBIDDEN');
      return;
    }

    res.status(404).send('NOT_FOUND');
    return;
  }

  await new Promise<void>((resolve) => {
    res.sendFile(targetPath, (error) => {
      if (!error) {
        resolve();
        return;
      }

      if (!res.headersSent) {
        res.status(500).send('SHARED_FILE_DELIVERY_FAILED');
      }
      resolve();
    });
  });
}
