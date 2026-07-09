import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { VideoCollectionStore, VideoCollectionTypeResponse } from '../../../store/dlna/videoCollection';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoCollectionDetailRequest = { id: number };

type Props = LogicFuncProps<void, VideoCollectionDetailRequest>;

const fieldSchema = z.object({ id: z.number() });

export default async function (requestData: Props): Promise<VideoCollectionTypeResponse | undefined> {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoCollectionDetailRequest>(fieldSchema, body);
  return await VideoCollectionStore.detail(verifyData.id);
}

