import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务选项请求参数
 */
export interface GetTaskOptionsRequest {
  gid: string;
}

/**
 * 任务选项数据结构
 */
export interface TaskOptions {
  'all-proxy'?: string;
  'all-proxy-passwd'?: string;
  'all-proxy-user'?: string;
  'allow-overwrite'?: string;
  'allow-piece-length-change'?: string;
  'always-resume'?: string;
  'async-dns'?: string;
  'auto-file-renaming'?: string;
  'bt-enable-hook-after-hash-check'?: string;
  'bt-enable-lpd'?: string;
  'bt-exclude-tracker'?: string;
  'bt-external-ip'?: string;
  'bt-force-encryption'?: string;
  'bt-hash-check-seed'?: string;
  'bt-load-saved-metadata'?: string;
  'bt-max-peers'?: string;
  'bt-metadata-only'?: string;
  'bt-min-crypto-level'?: string;
  'bt-prioritize-piece'?: string;
  'bt-remove-unselected-file'?: string;
  'bt-request-peer-speed-limit'?: string;
  'bt-require-crypto'?: string;
  'bt-save-metadata'?: string;
  'bt-seed-unverified'?: string;
  'bt-stop-timeout'?: string;
  'bt-tracker-connect-timeout'?: string;
  'bt-tracker-interval'?: string;
  'bt-tracker-timeout'?: string;
  'check-integrity'?: string;
  checksum?: string;
  'conditional-get'?: string;
  'connect-timeout'?: string;
  'content-disposition-default-utf8'?: string;
  continue?: string;
  dir?: string;
  'disable-ipv6'?: string;
  'disk-cache'?: string;
  'download-result'?: string;
  'dry-run'?: string;
  'enable-color'?: string;
  'enable-http-keep-alive'?: string;
  'enable-http-pipelining'?: string;
  'enable-mmap'?: string;
  'enable-peer-exchange'?: string;
  'file-allocation'?: string;
  'follow-metalink'?: string;
  'follow-torrent'?: string;
  'force-save'?: string;
  'ftp-passwd'?: string;
  'ftp-pasv'?: string;
  'ftp-proxy'?: string;
  'ftp-proxy-passwd'?: string;
  'ftp-proxy-user'?: string;
  'ftp-reuse-connection'?: string;
  'ftp-type'?: string;
  'ftp-user'?: string;
  'hash-check-only'?: string;
  header?: string;
  'http-accept-gzip'?: string;
  'http-auth-challenge'?: string;
  'http-no-cache'?: string;
  'http-passwd'?: string;
  'http-proxy'?: string;
  'http-proxy-passwd'?: string;
  'http-proxy-user'?: string;
  'http-user'?: string;
  'https-proxy'?: string;
  'https-proxy-passwd'?: string;
  'https-proxy-user'?: string;
  'keep-unfinished-download-result'?: string;
  'listen-port'?: string;
  log?: string;
  'log-level'?: string;
  'lowest-speed-limit'?: string;
  'max-concurrent-downloads'?: string;
  'max-connection-per-server'?: string;
  'max-download-limit'?: string;
  'max-download-result'?: string;
  'max-file-not-found'?: string;
  'max-mmap-limit'?: string;
  'max-overall-download-limit'?: string;
  'max-overall-upload-limit'?: string;
  'max-resume-failure-tries'?: string;
  'max-tries'?: string;
  'max-upload-limit'?: string;
  'metalink-enable-unique-protocol'?: string;
  'metalink-preferred-protocol'?: string;
  'min-split-size'?: string;
  'no-file-allocation-limit'?: string;
  'no-netrc'?: string;
  'no-proxy'?: string;
  out?: string;
  'parameterized-uri'?: string;
  pause?: string;
  'pause-metadata'?: string;
  'piece-length'?: string;
  'proxy-method'?: string;
  'realtime-chunk-checksum'?: string;
  referer?: string;
  'remote-time'?: string;
  'remove-control-file'?: string;
  'retry-wait'?: string;
  'reuse-uri'?: string;
  'rpc-allow-origin-all'?: string;
  'rpc-certificate'?: string;
  'rpc-listen-all'?: string;
  'rpc-listen-port'?: string;
  'rpc-max-request-size'?: string;
  'rpc-passwd'?: string;
  'rpc-private-key'?: string;
  'rpc-save-upload-metadata'?: string;
  'rpc-secret'?: string;
  'rpc-secure'?: string;
  'rpc-user'?: string;
  'save-cookies'?: string;
  'save-session'?: string;
  'save-session-interval'?: string;
  'seed-ratio'?: string;
  'seed-time'?: string;
  split?: string;
  'ssh-host-key-md'?: string;
  'stream-piece-selector'?: string;
  'summary-interval'?: string;
  timeout?: string;
  'uri-selector'?: string;
  'use-head'?: string;
  'user-agent'?: string;
}

type GetTaskOptionsProps = LogicFuncProps<GetTaskOptionsRequest, TaskOptions>;

/**
 * 获取任务选项
 * 获取指定GID任务的选项配置
 */
export default async function getTaskOptions({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskOptionsProps): Promise<TaskOptions> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务选项:', gid);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取任务选项
  const result = (await Aria2Application.engineClient.getOption({
    gid,
  })) as TaskOptions;

  aria2Logger.info('[Aria2-Server] 获取任务选项成功');

  return result;
}
