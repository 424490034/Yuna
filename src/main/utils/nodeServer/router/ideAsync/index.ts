import { NodeIPCServerUrl } from '../../consts/router'
import ideTerminalRpc from '../../server/ideAsync/terminalRpc'
import ideBrowserRpc from '../../server/ideAsync/browserRpc'
import ideSettingsRpc from '../../server/ideAsync/settingsRpc'
import ideChatRpc from '../../server/ideAsync/chatRpc'
import ideWorkspaceRpc from '../../server/ideAsync/workspaceRpc'
import ideGitRpc from '../../server/ideAsync/gitRpc'
import idePluginRpc from '../../server/ideAsync/pluginRpc'

export const ideAsyncRouter = {
  [NodeIPCServerUrl.IdeTerminalRpc]: ideTerminalRpc,
  [NodeIPCServerUrl.IdeBrowserRpc]: ideBrowserRpc,
  [NodeIPCServerUrl.IdeSettingsRpc]: ideSettingsRpc,
  [NodeIPCServerUrl.IdeChatRpc]: ideChatRpc,
  [NodeIPCServerUrl.IdeWorkspaceRpc]: ideWorkspaceRpc,
  [NodeIPCServerUrl.IdeGitRpc]: ideGitRpc,
  [NodeIPCServerUrl.IdePluginRpc]: idePluginRpc,
}
