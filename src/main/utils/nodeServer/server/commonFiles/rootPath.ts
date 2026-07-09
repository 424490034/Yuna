import { LogicFuncProps } from '../../router';
import {
  CommonFilesRootPathRequest,
  CommonFilesRootPathResponse,
} from './types';
import { getCommonRootPath } from './utils';

// info 根路径接口参数
export type CommonFilesRootPathProps = LogicFuncProps<
  CommonFilesRootPathResponse,
  CommonFilesRootPathRequest
>;

// info 获取常用目录真实路径
export default async (props: CommonFilesRootPathProps) => {
  const {
    requestBody: {
      body: { rootType },
    },
  } = props;

  return {
    rootType,
    path: getCommonRootPath(rootType),
  };
};
