import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { VideoCollectionStore, VideoCollectionInsert } from '../../../store/dlna/videoCollection';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoCollectionAddRequest = VideoCollectionInsert;

type Props = LogicFuncProps<void, VideoCollectionAddRequest>;

const fieldSchema = z.object({
  name: z.string(),
  sort: z.number().optional(),
});

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoCollectionAddRequest>(fieldSchema, body);
  await VideoCollectionStore.insertCollection(verifyData);
  return 'success';
}

