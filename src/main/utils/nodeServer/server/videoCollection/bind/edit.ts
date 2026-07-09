import { z } from 'zod'
import { LogicFuncProps } from '../../../router'
import { VideoCollectionStore } from '../../../store/dlna/videoCollection'
import { fieldVerify } from '../../../utils/fieldVerify'

export type VideoCollectionEditAssignVideoRequest = { videoId: number; name: string }

type Props = LogicFuncProps<void, VideoCollectionEditAssignVideoRequest>

const fieldSchema = z.object({ videoId: z.number(), name: z.string() })

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData

  const verifyData = fieldVerify<VideoCollectionEditAssignVideoRequest>(fieldSchema, body)
  await VideoCollectionStore.updateSql({
    name: VideoCollectionStore.modelAssetKey,
    data: { name: verifyData.name, updateTime: +new Date() },
    id: verifyData.videoId,
  })
  return 'success'
}
