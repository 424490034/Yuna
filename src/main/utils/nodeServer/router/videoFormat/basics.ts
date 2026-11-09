// info 视频转码模块 - 视频转码配置相关
import VideoConfigQueryFunc from '../../server/video/task/config/query';
import VideoConfigEditFunc from '../../server/video/task/config/edit';

// info 视频转码模块 - 视频转码列表相关
import VideoTaskAddFunc from '../../server/video/task/add';
import VideoTaskDelFunc from '../../server/video/task/del';
import VideoTaskQueryFunc from '../../server/video/task/query';
import VideoTaskEditFunc from '../../server/video/task/edit';

// info 视频转码模块 - 视频转码进度相关
import VideoFormatStartFunc from '../../server/video/format/start';
import VideoFormatQueryFunc from '../../server/video/format/query';
import VideoFormatProgressFunc from '../../server/video/format/progress';
import VideoFfmpegStatusFunc from '../../server/video/format/ffmpegStatus';
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  // info 视频转码模块 - 视频转码配置相关
  [NodeIPCServerUrl.VideoConfigQuery]: VideoConfigQueryFunc,
  [NodeIPCServerUrl.VideoConfigEdit]: VideoConfigEditFunc,

  // info 视频转换模块 - 视频转码列表相关
  [NodeIPCServerUrl.VideoTaskAdd]: VideoTaskAddFunc,
  [NodeIPCServerUrl.VideoTaskEdit]: VideoTaskEditFunc,
  [NodeIPCServerUrl.VideoTaskDel]: VideoTaskDelFunc,
  [NodeIPCServerUrl.VideoTaskQuery]: VideoTaskQueryFunc,

  // info 视频转码模块 - 视频转码进度相关
  [NodeIPCServerUrl.VideoFormatStart]: VideoFormatStartFunc,
  [NodeIPCServerUrl.VideoFormatQuery]: VideoFormatQueryFunc,
  [NodeIPCServerUrl.VideoFormatProgress]: VideoFormatProgressFunc,
  [NodeIPCServerUrl.VideoFfmpegStatus]: VideoFfmpegStatusFunc,
};
