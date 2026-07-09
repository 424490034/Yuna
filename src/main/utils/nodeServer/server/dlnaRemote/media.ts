import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { ensureDLNARemoteUploadRootDir, isPathInsideDLNARemoteUploadRoot, verifyDLNARemoteMediaUrl } from './uploadUtils';

type DLNARemoteMediaProps = LogicFuncProps<{ storedName: string }, string>;

export default async function dlnaRemoteMedia({ requestBody: req, responseBody: res }: DLNARemoteMediaProps) {
  const storedName = typeof req.params.storedName === 'string' ? req.params.storedName : undefined;
  const sig = typeof req.query.sig === 'string' ? req.query.sig : undefined;
  const exp = typeof req.query.exp === 'string' ? req.query.exp : undefined;

  if (!storedName || !verifyDLNARemoteMediaUrl(storedName, sig, exp)) {
    res.status(403).send('FORBIDDEN');
    return;
  }

  const record = DLNARemoteUploadRecordStore.findByStoredName(storedName);
  if (!record) {
    res.status(404).send('NOT_FOUND');
    return;
  }

  const uploadRootDir = ensureDLNARemoteUploadRootDir();
  const absolutePath = path.resolve(record.absolutePath);

  if (!isPathInsideDLNARemoteUploadRoot(absolutePath, uploadRootDir)) {
    res.status(403).send('FORBIDDEN');
    return;
  }

  if (!fs.existsSync(absolutePath)) {
    res.status(404).send('NOT_FOUND');
    return;
  }

  await new Promise<void>((resolve) => {
    res.sendFile(absolutePath, (error) => {
      if (!error) {
        resolve();
        return;
      }

      if (!res.headersSent) {
        res.status(500).send('MEDIA_DELIVERY_FAILED');
      }
      resolve();
    });
  });
}
