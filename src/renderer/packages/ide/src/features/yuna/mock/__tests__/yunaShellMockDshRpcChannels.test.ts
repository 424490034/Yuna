/** 生产平台壳必须把 DSH 专用 Chat RPC 转发到真实主进程。 */
import { IDE_CHAT_RPC_CHANNELS } from '../../../../../../agent-chat/src/mock/yunaShellMock';

it.each([
  'chat:dshForkSession',
  'dsh:readSessionEvents',
  'dsh:readSessionProjections',
  'chat:dshActionCardAct',
  'dsh:executeSessionCommand',
  'workspace:beginAttachmentUpload',
  'workspace:appendAttachmentUpload',
  'workspace:finishAttachmentUpload',
  'workspace:cancelAttachmentUpload',
])('DSH channel %s 不落入 mock 默认分支', channel => {
  expect(IDE_CHAT_RPC_CHANNELS.has(channel)).toBe(true);
});
