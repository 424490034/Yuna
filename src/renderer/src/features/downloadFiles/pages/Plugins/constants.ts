import { localized } from '../../i18n';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginHookName,
} from '../../../../../../main/utils/downloadPlugins/types';

/** 能力风险等级 */
export type CapabilityRisk = 'low' | 'medium' | 'high';

/** 能力风险顺序 */
export const RISK_ORDER: CapabilityRisk[] = ['high', 'medium', 'low'];

/** 风险等级文案 */
export const CAPABILITY_RISK_TEXT: Record<CapabilityRisk, string> = localized({
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
});

/** 能力风险分组 */
export const CAPABILITY_RISK: Record<
  DownloadPluginCapabilityName,
  CapabilityRisk
> = {
  log: 'low',
  app: 'low',
  i18n: 'low',
  storage: 'medium',
  metadata: 'medium',
  notify: 'low',
  http: 'high',
  crypto: 'medium',
  ffmpeg: 'high',
  'fs.storage.read': 'medium',
  'fs.storage.write': 'high',
  'secret.read': 'high',
  'secret.write': 'high',
};

/** 能力说明 */
export const CAPABILITY_TEXT: Record<
  DownloadPluginCapabilityName,
  string
> = localized({
  log: "Write plugin logs",
  app: "Read app name, version and platform",
  i18n: "Resolve built-in localized strings",
  storage: "Read and write plugin key-value storage",
  metadata: "Read and write current task metadata",
  notify: "Send in-app notification events",
  http: "Send controlled HTTP requests",
  crypto: "Hash, HMAC, encode and generate random bytes",
  ffmpeg: "Probe and process local media with the host FFmpeg binary; outputs stay in plugin temporary storage",
  'fs.storage.read': "Read files inside the plugin storage directory",
  'fs.storage.write': "Write, rename and delete files inside the plugin storage directory",
  'secret.read': "Read plugin secrets",
  'secret.write': "Create, update and delete plugin secrets",
});

/** 钩子说明 */
export const HOOK_TEXT: Record<DownloadPluginHookName, string> = localized({
  beforeCreate: "Modify the URL, request headers, save directory and restricted engine options before creating a download task",
  beforeFinalize: "Runs before a completed task is finalized; may update the final file path",
  afterComplete: "Runs after a task completes; cannot modify task status",
  onError: "Runs after a task fails; cannot modify task status",
});

/** 日志级别文案 */
export const LOG_LEVEL_TEXT: Record<'info' | 'warn' | 'error', string> = localized({
  info: "Info",
  warn: "Warning",
  error: "Error",
});
