import { z } from 'zod'
import { LogicFuncProps } from '../../../router'
import { VideoCollectionStore } from '../../../store/dlna/videoCollection'
import { fieldVerify } from '../../../utils/fieldVerify'

export type VideoCollectionDelAssignVideoRequest = { collectionId: number; videoId: number }

type Props = LogicFuncProps<void, VideoCollectionDelAssignVideoRequest>

const fieldSchema = z.object({ collectionId: z.number(), videoId: z.number() })

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData

  const verifyData = fieldVerify<VideoCollectionDelAssignVideoRequest>(fieldSchema, body)
  await VideoCollectionStore.delVideoBind(verifyData.collectionId, verifyData.videoId)
  return 'success'
}
