import { LogicFuncProps } from '../../router';
import { downloadRecorderVideo } from '../../../routerWin/recorderFullScreen/win';

export type RecorderFullDownloadVideoRequest = {
  fileData: string;
  fileName: string;
  isShow?: boolean;
};

export type RecorderFullDownloadVideoResponse = {
  success: boolean;
  message?: string;
};

type RecorderFullDownloadVideoProps = LogicFuncProps<
  RecorderFullDownloadVideoResponse,
  RecorderFullDownloadVideoRequest
>;

export default async function (props: RecorderFullDownloadVideoProps) {
  try {
    const { fileData, fileName, isShow } = props.requestBody.body;
    
    if (!fileData || !fileName) {
      return {
        success: false,
        message: '缺少必需的参数：fileData 或 fileName',
      };
    }

    await downloadRecorderVideo({
      fileName,
      fileData,
      isShow,
    });

    return {
      success: true,
      message: '视频下载成功',
    };
  } catch (error) {
    return {
      success: false,
      message: `下载视频失败: ${error}`,
    };
  }
}