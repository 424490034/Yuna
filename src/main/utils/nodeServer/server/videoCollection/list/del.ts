import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { VideoCollectionStore } from '../../../store/dlna/videoCollection';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoCollectionDelRequest = { id: number };

type Props = LogicFuncProps<void, VideoCollectionDelRequest>;

const fieldSchema = z.object({ id: z.number() });

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoCollectionDelRequest>(fieldSchema, body);
  await VideoCollectionStore.delCollection(verifyData.id);
  return 'success';
}

