// info 渠道管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import { channelLogs, onebotWebhook } from '../../server/channels';
import {
  onebotRiskAcknowledge,
  onebotRiskState,
} from '../../server/channels/qq/onebot/onebotRiskGate';

export default {
  [NodeIPCServerUrl.ChannelsLogs]: channelLogs,
  [NodeIPCServerUrl.OnebotRiskState]: onebotRiskState,
  [NodeIPCServerUrl.OnebotRiskAcknowledge]: onebotRiskAcknowledge,
  [NodeIPCServerUrl.OnebotWebhook]: onebotWebhook,
};
