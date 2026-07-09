import { LogicFuncProps } from '../../router';
import { CommonFileActionResponse, CommonFileDropRequest } from './types';
import { copyCommonFileSourcesToTargetDirectory } from './utils';

// info 拖拽落盘接口参数
export type CommonFileDropProps = LogicFuncProps<
  CommonFileActionResponse,
  CommonFileDropRequest
>;

// info 拖拽文件到当前目录
export default async (props: CommonFileDropProps) => {
  const {
    requestBody: {
      body: { sourcePaths, targetPath },
    },
  } = props;

  if (!sourcePaths?.length) throw '拖拽文件未传入';
  if (!targetPath) throw '目标目录未传入';

  copyCommonFileSourcesToTargetDirectory({
    sourcePaths,
    targetPath,
  });

  return {
    success: true,
  };
};
