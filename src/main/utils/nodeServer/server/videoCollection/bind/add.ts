import { z } from 'zod'
import { LogicFuncProps } from '../../../router'
import { VideoCollectionStore } from '../../../store/dlna/videoCollection'
import { fieldVerify } from '../../../utils/fieldVerify'

export type VideoCollectionBindAssignVideoRequest = { collectionId: number; path: string; name?: string }

type Props = LogicFuncProps<void, VideoCollectionBindAssignVideoRequest>

const fieldSchema = z.object({ collectionId: z.number(), path: z.string(), name: z.string().optional() })

export default async function (requestData: Props) {
  const {
    requestBody: { body },
  } = requestData

  const verifyData = fieldVerify<VideoCollectionBindAssignVideoRequest>(fieldSchema, body)
  const assetId = await VideoCollectionStore.upsertAssetByPath(verifyData.path, verifyData.name)
  await VideoCollectionStore.insertVideoBind({ collectionId: verifyData.collectionId, videoId: assetId })
  return 'success'
}
