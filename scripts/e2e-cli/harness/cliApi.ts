// info 编程 CLI 端到端用例的 nodeServer 客户端（/api 前缀，统一 data 解包）
// info 与浏览器 E2E 的客户端分开：安装/启动接口耗时远超默认 20s 超时，需按接口自定义超时

// info 默认请求超时
const DEFAULT_TIMEOUT_MS = 20_000;

// info 通用 POST（返回 nodeServer 的 { data } 包体）
async function postData<T>(
  servePort: number,
  urlPath: string,
  body: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`POST ${urlPath} 失败 ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text) as T;
}

// info 可用终端条目
export interface TerminalInfo {
  id: string;
  name: string;
}

// info 获取可用终端列表
export async function getAvailableTerminals(servePort: number): Promise<TerminalInfo[]> {
  const result = await postData<{ data?: { terminals?: TerminalInfo[] } }>(
    servePort,
    '/ai/code-cli/get-available-terminals',
    {},
  );
  return result.data?.terminals ?? [];
}

// info 安装结果
export interface InstallResult {
  ok: boolean;
  message?: string;
  version?: string;
}

// info 安装工具（npm/mise 安装可达分钟级，超时放宽）
export async function installTool(
  servePort: number,
  toolId: string,
  timeoutMs = 600_000,
): Promise<InstallResult> {
  const result = await postData<{ data?: InstallResult }>(
    servePort,
    '/ai/code-cli/install-tool',
    { toolId },
    timeoutMs,
  );
  return result.data ?? { ok: false, message: '安装接口无返回体' };
}

// info 单个工具的持久化状态（仅写入本次用例关心的字段）
export interface ToolStatePatch {
  current?: string | null;
  providers?: Record<string, { modelId?: string | null; config?: Record<string, unknown> }>;
  terminal?: string;
  directory?: string;
}

// info 保存工具状态（providers/current/terminal/directory 可写）
export async function saveToolState(
  servePort: number,
  toolId: string,
  patch: ToolStatePatch,
): Promise<boolean> {
  const result = await postData<{ data?: { ok?: boolean } }>(
    servePort,
    '/ai/code-cli/save-config',
    { [toolId]: patch },
  );
  return result.data?.ok === true;
}

// info 写入配置入参
export interface WriteConfigArgs {
  toolId: string;
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

// info 写入配置文件
export async function writeConfigFiles(
  servePort: number,
  args: WriteConfigArgs,
): Promise<{ success: boolean; message?: string }> {
  const result = await postData<{ data?: { success?: boolean; message?: string } }>(
    servePort,
    '/ai/code-cli/write-config-files',
    args,
  );
  return { success: result.data?.success === true, message: result.data?.message };
}

// info 连接对账结果
export interface ConnectionAudit {
  matches: boolean | null;
  current?: { model?: string | null; gateway?: boolean };
  onDisk?: { model?: string | null };
}

// info 读取面板所选连接与磁盘连接的对账结果
export async function getConnection(
  servePort: number,
  toolId: string,
): Promise<ConnectionAudit> {
  const result = await postData<{ data?: ConnectionAudit }>(
    servePort,
    '/ai/code-cli/get-connection',
    { toolId },
  );
  return result.data ?? { matches: null };
}

// info 读取磁盘配置文件内容
export async function readConfigFiles(
  servePort: number,
  toolId: string,
): Promise<Array<{ target: string; content: string | null }>> {
  const result = await postData<{ data?: { files?: Array<{ target: string; content: string | null }> } }>(
    servePort,
    '/ai/code-cli/read-config-files',
    { toolId },
  );
  return result.data?.files ?? [];
}

// info 启动入参
export interface LaunchArgs {
  toolId: string;
  executable: string;
  directory: string;
  terminal: string;
  providerId?: string;
  modelId?: string;
}

// info 启动工具（真实拉起系统终端）
export async function launchTool(
  servePort: number,
  args: LaunchArgs,
): Promise<{ success: boolean; message?: string }> {
  const result = await postData<{ data?: { success?: boolean; message?: string } }>(
    servePort,
    '/ai/code-cli/launch-tool',
    args,
    60_000,
  );
  return { success: result.data?.success === true, message: result.data?.message };
}

// info 清理平台受管配置
export async function clearConfig(
  servePort: number,
  toolId: string,
): Promise<{ success: boolean; message?: string }> {
  const result = await postData<{ data?: { success?: boolean; message?: string } }>(
    servePort,
    '/ai/code-cli/clear-config',
    { toolId },
  );
  return { success: result.data?.success === true, message: result.data?.message };
}

// info 播种编程 CLI 用例专用供应商账户（本地不可达地址，仅用于配置写入与对账）
export async function seedCliProvider(
  servePort: number,
  account: {
    id: string;
    baseUrl: string;
    model: string;
    apiProtocol: 'anthropic-messages' | 'openai-completions' | 'openai-responses';
    apiKey: string;
  },
): Promise<void> {
  await postData(servePort, '/openclaw/provider-accounts', {
    method: 'POST',
    account: {
      id: account.id,
      vendorId: 'custom',
      label: 'E2E CLI Provider',
      authMode: 'api_key',
      baseUrl: account.baseUrl,
      apiProtocol: account.apiProtocol,
      model: account.model,
    },
    apiKey: account.apiKey,
  });
}
