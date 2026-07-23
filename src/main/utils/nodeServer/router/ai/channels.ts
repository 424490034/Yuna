// info 渠道管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  channelList,
  channelAccounts,
  channelConfig,
  channelDelete,
  channelForm,
  channelBinding,
  channelClearBinding,
  channelSessions,
  channelTypes,
  channelConnect,
  channelDisconnect,
  channelLogs,
} from '../../server/channels';

export default {
  [NodeIPCServerUrl.ChannelsList]: channelList,
  [NodeIPCServerUrl.ChannelsAccounts]: channelAccounts,
  [NodeIPCServerUrl.ChannelsConfig]: channelConfig,
  [NodeIPCServerUrl.ChannelsDelete]: channelDelete,
  [NodeIPCServerUrl.ChannelsForm]: channelForm,
  [NodeIPCServerUrl.ChannelsBinding]: channelBinding,
  [NodeIPCServerUrl.ChannelsClearBinding]: channelClearBinding,
  [NodeIPCServerUrl.ChannelsSessions]: channelSessions,
  [NodeIPCServerUrl.ChannelsTypes]: channelTypes,
  [NodeIPCServerUrl.ChannelsConnect]: channelConnect,
  [NodeIPCServerUrl.ChannelsDisconnect]: channelDisconnect,
  [NodeIPCServerUrl.ChannelsLogs]: channelLogs,
};