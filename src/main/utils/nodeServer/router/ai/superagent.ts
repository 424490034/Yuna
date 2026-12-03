// info Super-agent 路由注册：22 条契约路由映射到 httpRead / httpWrite
// info 默认 POST（项目约定），读取类额外放行 GET

import { NodeIPCServerUrl } from '../../consts/router';
import * as Read from '../../server/ai/superagent/httpRead';
import * as Write from '../../server/ai/superagent/httpWrite';

export default {
  // ===== 读取 =====
  [NodeIPCServerUrl.SuperAgentState]: Read.readState,
  [NodeIPCServerUrl.SuperAgentOverview]: Read.readOverview,
  [NodeIPCServerUrl.SuperAgentSources]: Read.readSources,
  [NodeIPCServerUrl.SuperAgentThreads]: Read.readThreads,
  [NodeIPCServerUrl.SuperAgentThreadDetail]: Read.readThreadDetail,
  [NodeIPCServerUrl.SuperAgentDecisions]: Read.readDecisions,
  [NodeIPCServerUrl.SuperAgentTickets]: Read.readTickets,
  [NodeIPCServerUrl.SuperAgentTicketDetail]: Read.readTicketDetail,
  [NodeIPCServerUrl.SuperAgentTicketBySession]: Read.readTicketBySession,
  [NodeIPCServerUrl.SuperAgentSettings]: Read.readSettings,
  [NodeIPCServerUrl.SuperAgentModels]: Read.readModels,
  [NodeIPCServerUrl.SuperAgentEvents]: Read.readEvents,
  [NodeIPCServerUrl.SuperAgentSessions]: Read.readSessions,
  [NodeIPCServerUrl.SuperAgentPrompts]: Read.readPrompts,

  // ===== 工单动作 =====
  [NodeIPCServerUrl.SuperAgentTicketRetry]: Write.retryTicketAction,
  [NodeIPCServerUrl.SuperAgentTicketStop]: Write.stopTicketAction,
  [NodeIPCServerUrl.SuperAgentTicketAnswer]: Write.answerTicketAction,
  [NodeIPCServerUrl.SuperAgentExecutorPause]: Write.setExecutorPaused,

  // ===== Trigger / Thread 动作 =====
  [NodeIPCServerUrl.SuperAgentTriggerHuman]: Write.createHumanTrigger,
  [NodeIPCServerUrl.SuperAgentTriggerRequeue]: Write.requeueTriggerAction,
  [NodeIPCServerUrl.SuperAgentThreadUnsubscribe]: Write.unsubscribeThreadAction,
  [NodeIPCServerUrl.SuperAgentDecisionDismiss]: Write.dismissDecisionAction,

  // ===== 设置 =====
  [NodeIPCServerUrl.SuperAgentSettingsBlock]: Write.saveSettingsBlock,
  [NodeIPCServerUrl.SuperAgentPromptsSave]: Write.savePrompts,

  // ===== 运维 =====
  [NodeIPCServerUrl.SuperAgentSetupCheck]: Write.recheckSetup,
  [NodeIPCServerUrl.SuperAgentPolicySync]: Write.syncPolicy,
  [NodeIPCServerUrl.SuperAgentSourceLabels]: Write.refreshSourceLabels,
};
