import { NodeIPCServerUrl } from '../../consts/router'
import asyncBrowserSession from '../../server/asyncBrowser/session'
import asyncBrowserClear from '../../server/asyncBrowser/clear'
import asyncBrowserCapture from '../../server/asyncBrowser/capture'

export const asyncBrowserRouter = {
  [NodeIPCServerUrl.AsyncBrowserSession]: asyncBrowserSession,
  [NodeIPCServerUrl.AsyncBrowserClear]: asyncBrowserClear,
  [NodeIPCServerUrl.AsyncBrowserCapture]: asyncBrowserCapture,
}
