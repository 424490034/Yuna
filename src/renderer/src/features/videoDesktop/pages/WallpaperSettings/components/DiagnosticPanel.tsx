import React, { useCallback, useState } from 'react';
import { Collapse } from 'antd';
import { WallpaperDiagnosticResponse } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  ConfigGroup,
  GroupTitle,
  DiagnosticContent,
  DiagnosticRow,
  DiagnosticLabel,
  DiagnosticValue,
  DiagnosticButton,
  DiagnosticActions,
  ActionButton,
} from './Styles';

// info 诊断操作类型
type DiagnosticAction =
  | 'healthCheck'
  | 'recoveryStats'
  | 'forceRecovery'
  | 'refreshZOrder'
  | 'explorerPid'
  | 'fullScreenStatus'
  | 'powerStatus'
  | 'idleTime'
  | 'activePauseReasons'
  | 'volumeStatus';

// info 诊断面板组件 Props
type DiagnosticPanelProps = {
  // info 诊断操作回调
  onDiagnostic: (action: DiagnosticAction) => Promise<WallpaperDiagnosticResponse>;
  // info 恢复默认配置回调
  onReset: () => void;
  // info 恢复默认配置禁用状态
  resetDisabled: boolean;
  // info 消息回调
  onSuccess: (msg: string) => void;
  // info 错误回调
  onError: (msg: string) => void;
};

// info 暂停原因中文映射
const PauseReasonLabel: Record<string, string> = {
  gameMode: '游戏模式',
  fullScreen: '窗口覆盖',
  idle: '用户空闲',
  batterySaver: '节电模式',
  lockScreen: '锁屏',
};

// info 诊断面板组件
export const DiagnosticPanel: React.FC<DiagnosticPanelProps> = ({
  onDiagnostic,
  onReset,
  resetDisabled,
  onSuccess,
  onError,
}) => {
  // info 诊断加载状态
  const [diagnosticLoading, setDiagnosticLoading] = useState<string | null>(null);
  // info 健康状态数据
  const [healthData, setHealthData] = useState<string>('');
  // info 恢复统计数据
  const [recoveryData, setRecoveryData] = useState<string>('');
  // info Explorer PID
  const [explorerPidData, setExplorerPidData] = useState<string>('');
  // info 全屏应用状态
  const [fullScreenData, setFullScreenData] = useState<string>('');
  // info 电源状态
  const [powerData, setPowerData] = useState<string>('');
  // info 空闲时间
  const [idleData, setIdleData] = useState<string>('');
  // info 暂停原因
  const [pauseReasonsData, setPauseReasonsData] = useState<string>('');
  // info 音量状态
  const [volumeData, setVolumeData] = useState<string>('');

  // info 执行诊断操作
  const handleDiagnostic = useCallback(
    async (action: DiagnosticAction) => {
      setDiagnosticLoading(action);
      try {
        const res = await onDiagnostic(action);
        if (res.action === 'healthCheck' && res.data) {
          const h = res.data;
          setHealthData(
            `WorkerW: ${h.isWorkerWValid ? '✅' : '❌'} | Progman: ${h.isProgmanValid ? '✅' : '❌'} | ShellDLL: ${h.isShellDLLDefViewValid ? '✅' : '❌'} | 窗口数: ${h.windowCount}`,
          );
        } else if (res.action === 'recoveryStats' && res.data) {
          const r = res.data;
          setRecoveryData(
            `恢复次数: ${r.totalRecoveries} | 连续失败: ${r.consecutiveFailures} | 检查间隔: ${r.healthCheckIntervalMs}ms`,
          );
        } else if (res.action === 'forceRecovery') {
          onSuccess(res.data ? '强制恢复成功' : '强制恢复失败');
        } else if (res.action === 'refreshZOrder') {
          onSuccess(res.data ? 'Z-Order 刷新成功' : 'Z-Order 刷新失败');
        } else if (res.action === 'explorerPid') {
          setExplorerPidData(res.data > 0 ? `PID: ${res.data}` : '未获取到');
        } else if (res.action === 'fullScreenStatus') {
          setFullScreenData(res.data ? '检测到全屏应用' : '未检测到全屏应用');
        } else if (res.action === 'powerStatus' && res.data) {
          const p = res.data;
          const acLabel = p.acPower === 1 ? 'AC 供电' : p.acPower === 0 ? '电池供电' : '电源状态未知';
          setPowerData(
            `${acLabel} | 电量: ${p.batteryPercent}% | ${p.isCharging ? '充电中' : '未充电'}`,
          );
        } else if (res.action === 'idleTime') {
          setIdleData(`${res.data} 秒`);
        } else if (res.action === 'activePauseReasons') {
          const reasons = res.data.map((r: string) => PauseReasonLabel[r] ?? r);
          setPauseReasonsData(reasons.length > 0 ? reasons.join(', ') : '无（壁纸正常运行）');
        } else if (res.action === 'volumeStatus' && res.data) {
          const v = res.data;
          if (v.pids.length === 0) {
            setVolumeData('无壁纸进程');
          } else {
            const items = v.pids.map((pid: number, i: number) => {
              const vol = v.volumes[i];
              const mute = v.mutes[i];
              const volStr = vol >= 0 ? `${Math.round(vol * 100)}%` : '未知';
              return `PID:${pid} ${mute ? '🔇' : `🔊${volStr}`}`;
            });
            setVolumeData(items.join(' | '));
          }
        }
      } catch {
        onError('诊断操作失败');
      } finally {
        setDiagnosticLoading(null);
      }
    },
    [onDiagnostic, onSuccess, onError],
  );

  return (
    <ConfigGroup>
      <Collapse
        ghost
        items={[
          {
            key: 'diagnostic',
            label: <GroupTitle>诊断与维护</GroupTitle>,
            children: (
              <DiagnosticContent>
                <DiagnosticRow>
                  <DiagnosticLabel>壁纸层状态</DiagnosticLabel>
                  <DiagnosticValue>
                    {healthData || '点击查询获取状态'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'healthCheck'}
                    onClick={() => handleDiagnostic('healthCheck')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>恢复统计</DiagnosticLabel>
                  <DiagnosticValue>
                    {recoveryData || '点击查询获取统计'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'recoveryStats'}
                    onClick={() => handleDiagnostic('recoveryStats')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>Explorer PID</DiagnosticLabel>
                  <DiagnosticValue>
                    {explorerPidData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'explorerPid'}
                    onClick={() => handleDiagnostic('explorerPid')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>全屏应用</DiagnosticLabel>
                  <DiagnosticValue>
                    {fullScreenData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'fullScreenStatus'}
                    onClick={() => handleDiagnostic('fullScreenStatus')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>电源状态</DiagnosticLabel>
                  <DiagnosticValue>
                    {powerData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'powerStatus'}
                    onClick={() => handleDiagnostic('powerStatus')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>空闲时间</DiagnosticLabel>
                  <DiagnosticValue>
                    {idleData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'idleTime'}
                    onClick={() => handleDiagnostic('idleTime')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>暂停原因</DiagnosticLabel>
                  <DiagnosticValue>
                    {pauseReasonsData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'activePauseReasons'}
                    onClick={() => handleDiagnostic('activePauseReasons')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticRow>
                  <DiagnosticLabel>进程音量</DiagnosticLabel>
                  <DiagnosticValue>
                    {volumeData || '点击查询获取'}
                  </DiagnosticValue>
                  <DiagnosticButton
                    size="small"
                    loading={diagnosticLoading === 'volumeStatus'}
                    onClick={() => handleDiagnostic('volumeStatus')}
                  >
                    查询
                  </DiagnosticButton>
                </DiagnosticRow>
                <DiagnosticActions>
                  <ActionButton
                    loading={diagnosticLoading === 'forceRecovery'}
                    onClick={() => handleDiagnostic('forceRecovery')}
                  >
                    强制恢复
                  </ActionButton>
                  <ActionButton
                    loading={diagnosticLoading === 'refreshZOrder'}
                    onClick={() => handleDiagnostic('refreshZOrder')}
                  >
                    刷新Z-Order
                  </ActionButton>
                  <ActionButton onClick={onReset} disabled={resetDisabled}>
                    恢复默认配置
                  </ActionButton>
                </DiagnosticActions>
              </DiagnosticContent>
            ),
          },
        ]}
      />
    </ConfigGroup>
  );
};
