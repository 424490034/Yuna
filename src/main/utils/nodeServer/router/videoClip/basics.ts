import { NodeIPCServerUrl } from '../../consts/router';
import ImageToVideoFunc from '../../server/videoClip/imageToVideo';
import ImagesToVideoFunc from '../../server/videoClip/imagesToVideo';
import AudioMergeFunc from '../../server/videoClip/audioMerge';
import AudioLoopToVideoFunc from '../../server/videoClip/audioLoopToVideo';
import AudiosToAudioFunc from '../../server/videoClip/audiosToAudio';
import ImageAndDynamicAudioMergeFunc from '../../server/videoClip/imageAndDynamicAudioMerge';
import VideoAndDynamicAudioMergesFunc from '../../server/videoClip/videoAndDynamicAudioMerges';

export default {
  [NodeIPCServerUrl.VideoClipAudioLoopToVideo]: AudioLoopToVideoFunc,
  [NodeIPCServerUrl.VideoClipToMergeAudio]: AudioMergeFunc,
  [NodeIPCServerUrl.VideoClipImageToVideo]: ImageToVideoFunc,
  [NodeIPCServerUrl.VideoClipImagesToVideo]: ImagesToVideoFunc,
  [NodeIPCServerUrl.VideoClipAudiosToAudio]: AudiosToAudioFunc,
  [NodeIPCServerUrl.VideoClipImageAndDynamicAudioMerge]:
    ImageAndDynamicAudioMergeFunc,
  [NodeIPCServerUrl.VideoClipVideoAndDynamicAudioMerge]:
    VideoAndDynamicAudioMergesFunc,
};
