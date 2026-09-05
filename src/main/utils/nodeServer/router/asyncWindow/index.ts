import { NodeIPCServerUrl } from '../../consts/router'
import asyncWindowOpen from '../../server/asyncWindow/open'
import asyncWindowManage from '../../server/asyncWindow/manage'
import asyncWindowSignal from '../../server/asyncWindow/signal'
import asyncWindowPick from '../../server/asyncWindow/pick'

export const asyncWindowRouter = {
  [NodeIPCServerUrl.AsyncWindowOpen]: asyncWindowOpen,
  [NodeIPCServerUrl.AsyncWindowManage]: asyncWindowManage,
  [NodeIPCServerUrl.AsyncWindowSignal]: asyncWindowSignal,
  [NodeIPCServerUrl.AsyncWindowPick]: asyncWindowPick,
}
