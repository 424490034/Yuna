import React, { useCallback, useEffect, useMemo } from 'react';
import styled from 'styled-components';
import { Tabs, Spin, Tag } from 'antd';
import { Modal } from '../../../../../components/Modal';
import { Color } from '../../../../../styles/Color';
import { FontWeight } from '../../../../../styles/FontWeight';
import { FontSize } from '../../../../../styles/FontSize';
import {
  useGetTaskStatus,
  useGetTaskFiles,
  useGetTaskPeers,
  useGetTaskServers,
  useGetTaskUris,
  useGetTaskOptions,
  TaskStatus,
  FileInfo,
  PeerInfo,
  ServerInfo,
  UriInfo,
  TaskOptions,
} from '../../../../../apis/aria2/query';

interface DownloadTaskDetailModalProps {
  visible: boolean;
  gid: string;
  onClose: () => void;
}

const GRAPHIC: string = '░▒▓█';

function bytesToSize(bytes: string | number, precision = 1): string {
  const b = typeof bytes === 'string' ? parseInt(bytes, 10) : bytes;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  if (!b || Number.isNaN(b) || b === 0) return '0 KB';
  const i = Math.floor(Math.log(b) / Math.log(1024));
  if (i === 0) return `${b} ${sizes[i]}`;
  return `${(b / 1024 ** i).toFixed(precision)} ${sizes[i]}`;
}

function timeFormat(seconds: number, prefix = '', suffix = ''): string {
  let secs = seconds || 0;
  if (secs <= 0) return '';
  if (secs > 86400) return `${prefix} > 1 day ${suffix}`;
  const hours = secs > 3600 ? `${Math.floor(secs / 3600)}h ` : '';
  secs %= 3600;
  const minutes = secs > 60 ? `${Math.floor(secs / 60)}m ` : '';
  secs %= 60;
  const s = `${secs}s`;
  const result = `${hours}${minutes}${s}`.trim();
  return result ? `${prefix} ${result} ${suffix}`.trim() : result;
}

function bitfieldToGraphic(text?: string): string {
  if (!text || text.length === 0) return '';
  const len = text.length;
  let result = '';
  for (let i = 0; i < len; i += 1) {
    const v = Number.parseInt(text[i] as string, 16);
    const idx = Math.floor(v / 4);
    result += `${GRAPHIC[idx]} `;
  }
  return result.trim();
}

// 新增：任务选项键的中文映射
const KEY_LABEL_MAP: Record<string, string> = {
  // 基础选项
  dir: '下载目录',
  out: '输出文件名',
  continue: '断点续传',
  split: '连接数',
  timeout: '超时时间(秒)',
  userAgent: '用户代理',

  // 文件处理
  allowOverwrite: '允许覆盖',
  allowPieceLengthChange: '允许分片长度变更',
  alwaysResume: '总是恢复',
  autoFileRenaming: '自动重命名',
  fileAllocation: '文件预分配',
  forceSave: '强制保存',
  removeControlFile: '删除控制文件',

  // 网络连接
  asyncDns: '异步DNS',
  connectTimeout: '连接超时(秒)',
  maxConnectionPerServer: '单服务器最大连接数',
  maxDownloadLimit: '单任务下载限速',
  maxUploadLimit: '单任务上传限速',
  lowestSpeedLimit: '最低速度限制',
  maxTries: '最大重试次数',
  retryWait: '重试等待(秒)',

  // HTTP 相关
  httpAcceptGzip: '接受Gzip压缩',
  httpAuthChallenge: 'HTTP认证挑战',
  httpNoCache: '禁用HTTP缓存',
  enableHttpKeepAlive: 'HTTP Keep-Alive',
  enableHttpPipelining: 'HTTP管线化',
  contentDispositionDefaultUtf8: 'UTF-8文件名',
  conditionalGet: '条件GET请求',
  remoteTime: '使用远程时间',

  // FTP 相关
  ftpPasv: 'FTP被动模式',
  ftpReuseConnection: 'FTP复用连接',
  ftpType: 'FTP传输类型',

  // 分片和校验
  minSplitSize: '最小分片大小',
  pieceLength: '分片大小',
  checkIntegrity: '校验完整性',
  hashCheckOnly: '只校验哈希',
  realtimeChunkChecksum: '实时分块校验',

  // 内存和存储
  enableMmap: '内存映射',
  maxMmapLimit: '最大内存映射限制',
  noFileAllocationLimit: '无文件预分配限制',
  maxFileNotFound: '最大未找到文件次数',
  maxResumeFailureTries: '最大断点失败次数',

  // URI 和代理
  uriSelector: 'URI选择器',
  useHead: '使用HEAD请求',
  parameterizedUri: '参数化URI',
  reuseUri: '重用URI',
  proxyMethod: '代理方法',

  // 重试策略
  retryOn400: '400错误重试',
  retryOn403: '403错误重试',
  retryOn406: '406错误重试',
  retryOnUnknown: '未知错误重试',

  // 其他选项
  dryRun: '空运行',
  pauseMetadata: '暂停元数据',
  streamPieceSelector: '流式片段选择器',
  enablePeerExchange: '启用PEX',
  noNetrc: '不使用.netrc',
  noWantDigestHeader: '不需要摘要头',
  saveNotFound: '保存未找到',

  // Metalink 相关
  followMetalink: '跟随Metalink',
  followTorrent: '跟随Torrent',
  metalinkEnableUniqueProtocol: 'Metalink启用唯一协议',
  metalinkPreferredProtocol: 'Metalink首选协议',

  // RPC 相关
  rpcSaveUploadMetadata: 'RPC保存上传元数据',

  // BitTorrent 相关
  btEnableHookAfterHashCheck: 'BT哈希校验后启用钩子',
  btEnableLpd: '启用BT本地发现',
  btForceEncryption: 'BT强制加密',
  btHashCheckSeed: 'BT校验后做种',
  btLoadSavedMetadata: 'BT加载已保存元数据',
  btMaxPeers: 'BT最大Peers数',
  btMetadataOnly: 'BT仅元数据',
  btMinCryptoLevel: 'BT最小加密级别',
  btPrioritizePiece: 'BT优先片段',
  btRemoveUnselectedFile: 'BT移除未选文件',
  btRequestPeerSpeedLimit: 'BT请求Peer速度限制',
  btRequireCrypto: 'BT需要加密',
  btSaveMetadata: 'BT保存元数据',
  btSeedUnverified: 'BT做种未验证',
  btStopTimeout: 'BT停止超时(秒)',
  btTracker: 'BT Tracker列表',
  btTrackerConnectTimeout: 'BT Tracker连接超时(秒)',
  btTrackerInterval: 'BT Tracker间隔(秒)',
  btTrackerTimeout: 'BT Tracker超时(秒)',

  // 做种相关
  seedRatio: '做种比率',
  seedTime: '做种时间(分钟)',
};

export const DownloadTaskDetailModal: React.FC<
  DownloadTaskDetailModalProps
> = ({ visible, gid, onClose }) => {
  const [{ data: status, loading: statusLoading }, fetchStatus] =
    useGetTaskStatus({ gid });
  const [{ data: uris, loading: urisLoading }, fetchUris] = useGetTaskUris({
    gid,
  });
  const [{ data: options, loading: optionsLoading }, fetchOptions] =
    useGetTaskOptions({ gid });
  const [{ data: peers, loading: peersLoading }, fetchPeers] = useGetTaskPeers({
    gid,
  });
  const [{ data: servers, loading: serversLoading }, fetchServers] =
    useGetTaskServers({ gid });
  const [{ data: files, loading: filesLoading }, fetchFiles] = useGetTaskFiles({
    gid,
  });

  useEffect(() => {
    if (visible) {
      // 仅在打开时拉取所有手动接口
      fetchStatus();
      fetchUris();
      fetchOptions();
      fetchPeers();
      fetchServers();
      fetchFiles();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const overviewContent = useMemo(() => {
    const s = status as TaskStatus | undefined;
    if (!s) return null;
    const total = bytesToSize(s.totalLength);
    const completed = bytesToSize(s.completedLength);
    // const uploaded = bytesToSize(s.uploadLength);
    const dSpeed = `${bytesToSize(s.downloadSpeed)}/s`;
    const uSpeed = `${bytesToSize(s.uploadSpeed)}/s`;
    const remainingSeconds = (() => {
      const totalNum = Number.parseInt(s.totalLength, 10);
      const completedNum = Number.parseInt(s.completedLength, 10);
      const speedNum = Number.parseInt(s.downloadSpeed, 10);
      if (!speedNum || speedNum <= 0) return 0;
      const left = totalNum - completedNum;
      return Math.ceil(left / speedNum);
    })();

    const bitfieldGraphic = bitfieldToGraphic(s.bitfield);

    const statusDict = {
      downloading: '下载中',
      waiting: '等待中',
      paused: '已暂停',
      stopped: '已停止',
      error: '错误',
      completed: '已完成',
    };
    return (
      <Section>
        <Row>
          <Label>状态</Label>
          <Value>
            <Tag
              color={
                s.status === 'completed'
                  ? 'green'
                  : s.status === 'paused'
                    ? 'default'
                    : s.status === 'error'
                      ? 'red'
                      : 'blue'
              }
            >
              {statusDict[s.status as keyof typeof statusDict] || '-'}
            </Tag>
          </Value>
        </Row>
        <Row>
          <Label>进度</Label>
          <Value>
            {completed} / {total}
          </Value>
        </Row>
        <Row>
          <Label>速度</Label>
          <Value>
            ↓ {dSpeed}{' '}
            {s.uploadSpeed !== '0' && s.uploadSpeed !== '0 B/s'
              ? ` | ↑ ${uSpeed}`
              : ''}
          </Value>
        </Row>
        <Row>
          <Label>连接</Label>
          <Value>{s.connections}</Value>
        </Row>
        {remainingSeconds > 0 && (
          <Row>
            <Label>剩余时间</Label>
            <Value>{timeFormat(remainingSeconds)}</Value>
          </Row>
        )}
        {s.dir && (
          <Row>
            <Label>目录</Label>
            <Value title={s.dir}>{s.dir}</Value>
          </Row>
        )}
        {bitfieldGraphic && (
          <Row>
            <Label>位图</Label>
            <Bitfield title={bitfieldGraphic}>{bitfieldGraphic}</Bitfield>
          </Row>
        )}
        {s.errorMessage && (
          <ErrorBox>
            错误 {s.errorCode ?? ''}: {s.errorMessage}
          </ErrorBox>
        )}
      </Section>
    );
  }, [status]);

  const filesContent = useMemo(() => {
    const list = (files as FileInfo[] | undefined) ?? [];
    if (!list.length) return <EmptyText>暂无文件</EmptyText>;
    return (
      <List>
        {list.map((f) => {
          const name = f.path.split(/[/\\]/).pop() ?? f.path;
          return (
            <ListItem key={`${f.index}-${f.path}`}>
              <div>
                <ItemName title={name}>{name}</ItemName>
                <Small>索引 #{f.index}</Small>
              </div>
              <div>
                <Small>
                  {bytesToSize(f.completedLength)} / {bytesToSize(f.length)}
                </Small>
              </div>
            </ListItem>
          );
        })}
      </List>
    );
  }, [files]);

  const peersContent = useMemo(() => {
    const list = (peers as PeerInfo[] | undefined) ?? [];
    if (!list.length) return <EmptyText>暂无对等连接</EmptyText>;
    return (
      <List>
        {list.map((p) => (
          <ListItem key={`${p.ip}:${p.port}`}>
            <div>
              <ItemName>
                {p.ip}:{p.port}
              </ItemName>
              <Small>{p.seeder === 'true' ? '做种' : '下载'}</Small>
            </div>
            <div>
              <Small>
                ↓ {bytesToSize(p.downloadSpeed)}/s | ↑{' '}
                {bytesToSize(p.uploadSpeed)}/s
              </Small>
              {p.bitfield && (
                <Bitfield style={{ marginTop: 4 }}>
                  {bitfieldToGraphic(p.bitfield)}
                </Bitfield>
              )}
            </div>
          </ListItem>
        ))}
      </List>
    );
  }, [peers]);

  const serversContent = useMemo(() => {
    const list = (servers as ServerInfo[] | undefined) ?? [];
    if (!list.length) return <EmptyText>暂无服务器</EmptyText>;
    return (
      <List>
        {list.map((sItem) => (
          <ListItem key={sItem.index}>
            <div>
              <ItemName>文件索引 #{sItem.index}</ItemName>
            </div>
            <ServerList>
              {sItem.servers.map((sv) => (
                <li key={sv.uri}>
                  <Small title={sv.uri}>{sv.currentUri || sv.uri}</Small>
                  <Small>↓ {bytesToSize(sv.downloadSpeed)}/s</Small>
                </li>
              ))}
            </ServerList>
          </ListItem>
        ))}
      </List>
    );
  }, [servers]);

  const urisContent = useMemo(() => {
    const matrix = (uris as UriInfo[][] | undefined) ?? [];
    const list = matrix.flat();
    if (!list.length) return <EmptyText>暂无链接</EmptyText>;
    return (
      <List>
        {list.map((u) => (
          <ListItem key={`${u.uri}-${u.status}`}>
            <div>
              <ItemName title={u.uri}>{u.uri}</ItemName>
              <Small>{u.status}</Small>
            </div>
          </ListItem>
        ))}
      </List>
    );
  }, [uris]);

  // 新增：键和值转义函数
  const translateKey = useCallback((key: string): string => {
    return KEY_LABEL_MAP[key] ?? key;
  }, []);

  const formatOptionValue = useCallback((v: unknown): string => {
    if (typeof v === 'boolean') return v ? '开启' : '关闭';
    if (typeof v === 'string') {
      const lv = v.toLowerCase();
      if (lv === 'true') return '开启';
      if (lv === 'false') return '关闭';
      return v;
    }
    if (v == null) return '';
    return String(v);
  }, []);

  const optionsContent = useMemo(() => {
    const opt = (options as TaskOptions | undefined) ?? {};
    const entries = Object.entries(opt);
    if (!entries.length) return <EmptyText>暂无配置</EmptyText>;
    return (
      <OptionsGrid>
        {entries.map(([k, v]) => (
          <div key={k} className="row">
            <span className="k" title={translateKey(k)}>
              {translateKey(k)}
            </span>
            <span className="v" title={formatOptionValue(v)}>
              {formatOptionValue(v)}
            </span>
          </div>
        ))}
      </OptionsGrid>
    );
  }, [options, translateKey, formatOptionValue]);

  const items = useMemo(
    () => [
      {
        key: 'overview',
        label: '概览',
        children: statusLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          overviewContent
        ),
      },
      {
        key: 'files',
        label: '文件',
        children: filesLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          filesContent
        ),
      },
      {
        key: 'peers',
        label: '对等节点',
        children: peersLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          peersContent
        ),
      },
      {
        key: 'servers',
        label: '服务器',
        children: serversLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          serversContent
        ),
      },
      {
        key: 'uris',
        label: '链接',
        children: urisLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          urisContent
        ),
      },
      {
        key: 'options',
        label: '选项',
        children: optionsLoading ? (
          <Center>
            <Spin />
          </Center>
        ) : (
          optionsContent
        ),
      },
    ],
    [
      statusLoading,
      overviewContent,
      filesLoading,
      filesContent,
      peersLoading,
      peersContent,
      serversLoading,
      serversContent,
      urisLoading,
      urisContent,
      optionsLoading,
      optionsContent,
    ],
  );

  const handleCancel = useCallback(() => {
    onClose();
  }, [onClose]);

  return (
    <Modal
      open={visible}
      onCancel={handleCancel}
      footer={null}
      width={800}
      title="任务详情"
    >
      <Tabs
        items={items}
        style={{
          width: '100%',
        }}
      />
    </Modal>
  );
};

const Section = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const Row = styled.div`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const Label = styled.span`
  min-width: 80px;
  color: ${Color.TextSecondary};
  font-weight: ${FontWeight.Medium};
`;

const Value = styled.span`
  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Regular};
`;

const Bitfield = styled.pre`
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono',
    'Courier New', monospace;
  color: ${Color.TextSecondary};
`;

const ErrorBox = styled.div`
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  color: ${Color.TextRed};
  background: ${Color.BackgroundRed};
  font-size: ${FontSize.Small};
`;

const List = styled.ul`
  width: 100%;
  list-style: none;
  padding: 0;
  margin: 0;
`;

const ListItem = styled.li`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 8px 0;
  border-bottom: 1px solid ${Color.BorderPrimary};
`;

const ItemName = styled.div`
  max-width: 520px;
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Small = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

const ServerList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 4px;
  list-style: none;
  padding: 0;
  margin: 0;

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
`;

const OptionsGrid = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 450px;
  overflow-y: auto;

  .row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 0;
    border-bottom: 1px solid ${Color.BorderPrimary};
  }

  .k {
    color: ${Color.TextSecondary};
    font-weight: ${FontWeight.Medium};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .v {
    color: ${Color.TextPrimary};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const Center = styled.div`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
`;

const EmptyText = styled.div`
  color: ${Color.TextSecondary};
`;
