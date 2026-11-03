// info 渠道管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import { channelLogs } from '../../server/channels';

export default {
  [NodeIPCServerUrl.ChannelsLogs]: channelLogs,
};
