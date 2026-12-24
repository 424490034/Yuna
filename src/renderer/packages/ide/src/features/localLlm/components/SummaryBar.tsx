/**
 * 顶部摘要栏：标题、数量摘要、硬件、派生操作与模块级操作。
 */
import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { Button, Popconfirm } from 'antd';
import {
  AppstoreOutlined,
  CompassOutlined,
  DeleteOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  ImportOutlined,
  LineChartOutlined,
  ShareAltOutlined,
  SlidersOutlined,
  PartitionOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type {
  LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';
import { ACTIVITY_LABELS } from '../utils/labels';
import { formatPercent } from '../utils/modelFormat';
import { describeHardware, resolveActivityTarget } from '../utils/summaryHelpers';
import { ModulePicker } from './ModulePicker';
import {
  StatBlock,
  StatLabel,
  StatNumber,
  SummaryLine,
  TopBar,
  TopBarActions,
  TopBarMain,
} from './localLlm.styles';
import { ChipPill, Eyebrow, ViewTitle } from '../theme/plinthShell.styles';
import { HardwareChip } from './summaryBarStyled';

// 摘要栏属性
interface SummaryBarProps {
  // 最新快照
  snapshot: LocalLlmSnapshot;
  // 进行中的动作
  pending: ReadonlySet<LocalLlmAction>;
  // 选择模块文件夹
  onSelectFolder: () => void | Promise<void>;
  // 选择模块文件
  onSelectFile: () => void | Promise<void>;
  // 清除模块配置
  onClearModule: () => void | Promise<void>;
  // 刷新快照
  onRefresh: () => void | Promise<void>;
  // 打开运行日志窗口
  onOpenLogs: () => void;
  // 打开 LoRA 适配器列表窗口
  onOpenAdapters: () => void;
  // 打开 Hugging Face 模型发现窗口
  onOpenDiscover: () => void;
  // 打开速度测试窗口
  onOpenBenchmark: () => void;
  // 打开量化任务窗口
  onOpenQuantize: () => void;
  // 打开 imatrix 生成窗口
  onOpenImatrix: () => void;
  // 打开 HF 转 GGUF 窗口
  onOpenHfConvert: () => void;
  // 打开 llama.cpp 构建目录窗口
  onOpenLlamaBuild: () => void;
  // 打开 GPU 层数扫描窗口
  onOpenGpuSweep: () => void;
  // 打开 PEFT LoRA 转换窗口
  onOpenLoraConvert: () => void;
  // 打开按模式设置窗口
  onOpenModeDefaults: () => void;
}


// 顶部摘要栏
export function SummaryBar(props: SummaryBarProps): ReactElement {
  // 解构快照与待用数据
  const { snapshot, pending } = props;
  // 已加载的实例数量
  const loadedCount = snapshot.instances.filter(
    (instance) => instance.state !== 'unloaded',
  ).length;
  // 硬件摘要
  const hardware = useMemo(() => describeHardware(snapshot), [snapshot]);
  // 模块版本摘要
  const moduleVersion = snapshot.module?.moduleVersion ?? null;
  // 进行中的派生操作
  const activities = snapshot.activities;
  // 模块选择是否进行中
  const selecting = pending.has('selectFolder') || pending.has('selectFile');

  return (
    <TopBar>
      <TopBarMain>
        <Eyebrow>本地推理 · 模块 {moduleVersion ?? '未配置'}</Eyebrow>
        <ViewTitle>本地模型</ViewTitle>
        <SummaryLine>
          <StatBlock>
            <StatNumber>{snapshot.models.length}</StatNumber>
            <StatLabel>模型</StatLabel>
          </StatBlock>
          <StatBlock>
            <StatNumber>{snapshot.instances.length}</StatNumber>
            <StatLabel>实例</StatLabel>
          </StatBlock>
          <StatBlock>
            <StatNumber>{loadedCount}</StatNumber>
            <StatLabel>已加载</StatLabel>
          </StatBlock>
          {hardware ? <HardwareChip title={hardware}>{hardware}</HardwareChip> : null}
          {activities.map((activity, index) => (
            <ChipPill
              key={`${activity.kind}-${activity.targetId ?? 'global'}-${index}`}
              $tone="accent"
              title={`${ACTIVITY_LABELS[activity.kind]}${activity.percent !== null ? ` ${formatPercent(activity.percent)}` : ''}`}
            >
              {ACTIVITY_LABELS[activity.kind]}
              {resolveActivityTarget(activity, snapshot.models, snapshot)
                ? ` · ${resolveActivityTarget(activity, snapshot.models, snapshot)}`
                : ''}
              {activity.percent !== null ? ` · ${formatPercent(activity.percent)}` : ''}
            </ChipPill>
          ))}
        </SummaryLine>
      </TopBarMain>
      <TopBarActions>
        <ModulePicker
          pending={pending}
          canSelect={snapshot.canSelectModule}
          size="small"
          onSelectFolder={props.onSelectFolder}
          onSelectFile={props.onSelectFile}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<SlidersOutlined />}
          title="按模式设置"
          aria-label="按模式设置"
          onClick={props.onOpenModeDefaults}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ShareAltOutlined />}
          title="PEFT LoRA 转为 GGUF"
          aria-label="PEFT LoRA 转为 GGUF"
          onClick={props.onOpenLoraConvert}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<LineChartOutlined />}
          title="GPU 层数扫描"
          aria-label="GPU 层数扫描"
          onClick={props.onOpenGpuSweep}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ToolOutlined />}
          title="llama.cpp 构建目录"
          aria-label="llama.cpp 构建目录"
          onClick={props.onOpenLlamaBuild}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ImportOutlined />}
          title="HF 模型转为 GGUF"
          aria-label="HF 模型转为 GGUF"
          onClick={props.onOpenHfConvert}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<PartitionOutlined />}
          title="生成 imatrix"
          aria-label="生成 imatrix"
          onClick={props.onOpenImatrix}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ExperimentOutlined />}
          title="量化 GGUF 模型"
          aria-label="量化 GGUF 模型"
          onClick={props.onOpenQuantize}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ThunderboltOutlined />}
          title="运行速度测试"
          aria-label="运行速度测试"
          onClick={props.onOpenBenchmark}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<CompassOutlined />}
          title="发现 GGUF 模型"
          aria-label="发现 GGUF 模型"
          onClick={props.onOpenDiscover}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<AppstoreOutlined />}
          title="查看 LoRA 适配器"
          aria-label="查看 LoRA 适配器"
          onClick={props.onOpenAdapters}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<FileTextOutlined />}
          title="查看运行日志"
          aria-label="查看运行日志"
          onClick={props.onOpenLogs}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ReloadOutlined />}
          title="刷新状态"
          aria-label="刷新状态"
          loading={pending.has('refresh')}
          disabled={pending.has('refresh')}
          onClick={() => {
            void props.onRefresh();
          }}
        />
        <Popconfirm
          title="清除当前模块配置？"
          description="清除后需要重新选择模块文件夹或文件。"
          okText="清除"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          getPopupContainer={(trigger) => trigger?.parentElement ?? document.body}
          onConfirm={() => {
            void props.onClearModule();
          }}
        >
          <Button
            type="text"
            shape="circle"
            size="small"
            icon={<DeleteOutlined />}
            title="清除模块配置"
            aria-label="清除模块配置"
            loading={pending.has('clearModule')}
            disabled={
              !snapshot.configured ||
              pending.has('clearModule') ||
              selecting
            }
          />
        </Popconfirm>
      </TopBarActions>
    </TopBar>
  );
}
