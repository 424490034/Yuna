import { NodeIPCServerUrl } from '../../consts/router';
import {
  callLTCTool,
  getLTCVersion,
  getLTCHelp,
  queryLTCConfig,
  editLTCConfig,
} from '../../server/ltc';

/**
 * LTC歌词转换工具路由配置
 * 提供歌词下载和转换相关的API接口
 */
export const ltcRouter = {
  // 调用LTC工具进行歌词转换
  [NodeIPCServerUrl.LTCCallTool]: callLTCTool,

  // 获取LTC工具版本信息
  [NodeIPCServerUrl.LTCGetVersion]: getLTCVersion,

  // 获取LTC工具帮助信息
  [NodeIPCServerUrl.LTCGetHelp]: getLTCHelp,

  // 查询LTC配置
  [NodeIPCServerUrl.LTCConfigQuery]: queryLTCConfig,

  // 编辑LTC配置
  [NodeIPCServerUrl.LTCConfigEdit]: editLTCConfig,
};
