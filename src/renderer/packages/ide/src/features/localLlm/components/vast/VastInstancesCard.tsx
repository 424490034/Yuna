/**
 * vast.ai 面板的实例操作卡：操作条、模型下载 / 上传 / 列表、运行输出、隧道与实例开关。
 */
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import type { VastInstance } from '../../../../../../../../shared/localLlm/remote';
import type { RemoteOpState } from '../../../../../../../../shared/localLlm/remoteOps';
import type { RemoteTunnelInfo } from '../../../../../../../../shared/localLlm/remoteTunnels';
import { Card, Hint, ItemRow, Name, OpsOutput, Row, SelectWidth } from './vastWorkspaceStyled';

// 实例卡属性
interface VastInstancesCardProps {
  instances: VastInstance[];
  busy: boolean;
  pageLoading: boolean;
  opInstanceId: number | null;
  modelPath: string;
  mmprojPath?: string;
  opPort: number;
  repo: string;
  localPath: string;
  modelFiles: { path: string; size: number; name: string }[];
  ops: RemoteOpState | null;
  opsStarting?: boolean;
  tunnels: RemoteTunnelInfo[];
  rentals: { app: number[]; attached: number[] };
  attaching: boolean;
  tunnelBusy: boolean;
  filesBusy: boolean;
  probing: number | null;
  probes: Record<number, { text: string; hostkey?: boolean }>;
  onSetOpInstance: (id: number) => void;
  onSetModelPath: (path: string) => void;
  onSetMmprojPath?: (path: string) => void;
  onSetOpPort: (port: number) => void;
  onSetRepo: (repo: string) => void;
  onSetLocalPath: (path: string) => void;
  onRunOp: (kind: 'install' | 'start' | 'status' | 'stop') => void;
  onDownload: () => void;
  onUpload: () => void;
  onListFiles: () => void;
  onOpenTunnel: () => void;
  onCloseTunnel: (key: string) => void;
  onProbe: (id: number) => void;
  onToggleAttach: (id: number, attach: boolean) => void;
  onForgetHostkey: (id: number) => void;
  onAct: (id: number, action: 'start' | 'stop' | 'destroy') => void;
  onLoadInstances: () => void;
  onRefresh: () => void;
}

// 实例操作卡
export function VastInstancesCard(props: VastInstancesCardProps): ReactElement {
  const runningOp = Boolean(props.ops?.running) || Boolean(props.opsStarting);
  return (
    <Card>
      <Row>
        <strong>实例（{props.instances.length}）</strong>
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={props.onLoadInstances}>
          读取实例
        </Button>
      </Row>
      <Row>
        <SelectWidth>
          <Select
            placeholder="操作实例"
            value={props.opInstanceId ?? undefined}
            options={props.instances.map((instance) => ({
              value: instance.id,
              label: `#${instance.id} ${instance.label || instance.gpuName}`,
            }))}
            onChange={props.onSetOpInstance}
          />
        </SelectWidth>
        <Input
          placeholder="实例上的模型文件绝对路径"
          value={props.modelPath}
          onChange={(event) => props.onSetModelPath(event.target.value)}
        />
        <Input
          placeholder="可选：视觉投影 mmproj 远端路径（视觉模型填此启用多模态）"
          value={props.mmprojPath ?? ''}
          onChange={(event) => props.onSetMmprojPath?.(event.target.value)}
        />
        <InputNumber
          size="small"
          min={1024}
          max={65535}
          value={props.opPort}
          onChange={(value) => props.onSetOpPort(typeof value === 'number' ? value : 8080)}
        />
        <Button
          size="small"
          disabled={props.opInstanceId === null || runningOp}
          onClick={() => props.onRunOp('install')}
        >
          安装环境
        </Button>
        <Button
          size="small"
          type="primary"
          disabled={props.opInstanceId === null || runningOp || !props.modelPath.trim()}
          onClick={() => props.onRunOp('start')}
        >
          启动服务
        </Button>
        <Button
          size="small"
          disabled={props.opInstanceId === null || runningOp}
          onClick={() => props.onRunOp('status')}
        >
          查询状态
        </Button>
        <Button
          size="small"
          danger
          disabled={props.opInstanceId === null || runningOp}
          onClick={() => props.onRunOp('stop')}
        >
          停止服务
        </Button>
        <Button
          size="small"
          loading={props.tunnelBusy}
          disabled={props.opInstanceId === null || props.tunnelBusy}
          onClick={props.onOpenTunnel}
        >
          暴露到本地
        </Button>
      </Row>
      <Row>
        <Input
          placeholder="模型仓库 org/name（下载 GGUF 到实例）"
          value={props.repo}
          onChange={(event) => props.onSetRepo(event.target.value)}
        />
        <Button
          size="small"
          disabled={props.opInstanceId === null || runningOp || !props.repo.trim()}
          onClick={props.onDownload}
        >
          下载模型
        </Button>
        <Button
          size="small"
          loading={props.filesBusy}
          disabled={props.opInstanceId === null || props.filesBusy}
          onClick={props.onListFiles}
        >
          列出模型文件
        </Button>
      </Row>
      <Row>
        <Input
          placeholder="本机模型文件绝对路径（上传，≤32GB）"
          value={props.localPath}
          onChange={(event) => props.onSetLocalPath(event.target.value)}
        />
        <Button
          size="small"
          disabled={props.opInstanceId === null || runningOp || !props.localPath.trim()}
          onClick={props.onUpload}
        >
          上传到实例
        </Button>
      </Row>
      {props.modelFiles.map((file) => (
        <Row key={file.path}>
          <Hint>{`${file.name} · ${Math.round(file.size / 1024 / 1024)}MB · ${file.path}`}</Hint>
          <Button size="small" onClick={() => props.onSetModelPath(file.path)}>
            用作启动路径
          </Button>
        </Row>
      ))}
      {props.ops ? (
        <OpsOutput aria-label="远程操作输出">
          {props.ops.running ? `执行中（${props.ops.kind} · 实例 ${props.ops.instanceId}）\n` : ''}
          {props.ops.error ? `错误：${props.ops.error}\n` : ''}
          {props.ops.lines.slice(-12).join('\n')}
        </OpsOutput>
      ) : null}
      {props.tunnels.length > 0 ? (
        <Row>
          {props.tunnels.map((tunnel) => (
            <Hint key={tunnel.key}>
              {`vast/${tunnel.name} → 127.0.0.1:${tunnel.localPort}（${
                tunnel.status === 'ready' ? '就绪' : tunnel.status === 'opening' ? '连接中' : '已断开'
              }）`}
              <Button
                size="small"
                loading={props.tunnelBusy}
                disabled={props.tunnelBusy}
                onClick={() => props.onCloseTunnel(tunnel.key)}
              >
                关闭
              </Button>
            </Hint>
          ))}
        </Row>
      ) : null}
      {props.instances.map((instance) => (
        <ItemRow key={instance.id}>
          <Name>
            #{instance.id} {instance.label || instance.gpuName} · {instance.numGpus}×{instance.gpuRamMiB}MiB
          </Name>
          <Hint>{`${instance.status} · $${instance.dollarsPerHour.toFixed(3)}/h`}</Hint>
          {props.rentals.app.includes(instance.id) ? <Hint>本应用租的</Hint> : null}
          {props.rentals.attached.includes(instance.id) ? <Hint>已附着</Hint> : null}
          <Button
            size="small"
            loading={props.probing === instance.id}
            disabled={props.probing !== null}
            onClick={() => props.onProbe(instance.id)}
          >
            探测
          </Button>
          <Button
            size="small"
            loading={props.attaching}
            disabled={props.attaching}
            onClick={() => props.onToggleAttach(instance.id, !props.rentals.attached.includes(instance.id))}
          >
            {props.rentals.attached.includes(instance.id) ? '停止使用' : '附着使用'}
          </Button>
          {props.probes[instance.id] ? (
            <Hint>
              {props.probes[instance.id].text}
              {props.probes[instance.id].hostkey ? (
                <Button size="small" onClick={() => props.onForgetHostkey(instance.id)}>
                  遗忘主机密钥
                </Button>
              ) : null}
            </Hint>
          ) : null}
          <Button size="small" disabled={props.busy} onClick={() => props.onAct(instance.id, 'start')}>
            启动
          </Button>
          <Button size="small" disabled={props.busy} onClick={() => props.onAct(instance.id, 'stop')}>
            停止
          </Button>
          <Button size="small" danger disabled={props.busy} onClick={() => props.onAct(instance.id, 'destroy')}>
            销毁
          </Button>
        </ItemRow>
      ))}
    </Card>
  );
}
