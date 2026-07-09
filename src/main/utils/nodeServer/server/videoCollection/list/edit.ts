import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { VideoCollectionStore, VideoCollectionInsert } from '../../../store/dlna/videoCollection';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoCollectionEditRequest = { id: number } & Partial<VideoCollectionInsert>;

type Props = LogicFuncProps<void, VideoCollectionEditRequest>;

const fieldSchema = z.object({
  id: z.number(),
  sort: z.number().optional(),
  name: z.string().optional(),
});

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoCollectionEditRequest>(fieldSchema, body);
  const { id, ...data } = verifyData;
  await VideoCollectionStore.adjustSortCollection(id, data);
  return 'success';
}

