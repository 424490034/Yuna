/**
 * 网络源体检与模型目录残留清理面板（用于设置页「网络与存储」小节）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Checkbox, Popconfirm, message } from 'antd';
import { DeleteOutlined, ReloadOutlined } from '@ant-design/icons';
import type {
  LocalLlmCleanupScan,
  LocalLlmNetworkOrderMode,
  LocalLlmNetworkProbeResult,
} from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { formatBytes } from '../../utils/modelFormat';
import { ChipPill } from '../../theme/plinthShell.styles';
import {
  CardTitle,
  FieldRow,
  FieldText,
  SettingsCard,
} from './settingsStyled';

// 网络与存储卡片组
export function NetworkStorageSettings(): ReactElement {
  // 当前源顺序模式
  const [orderMode, setOrderMode] = useState<LocalLlmNetworkOrderMode>('auto');
  // 体检结果
  const [probe, setProbe] = useState<LocalLlmNetworkProbeResult | null>(null);
  // 体检进行中
  const [probing, setProbing] = useState(false);
  // 设置顺序进行中
  const [orderBusy, setOrderBusy] = useState(false);
  // 残留扫描结果
  const [scan, setScan] = useState<LocalLlmCleanupScan | null>(null);
  // 扫描中
  const [scanning, setScanning] = useState(false);
  // 清理中
  const [cleaning, setCleaning] = useState(false);
  // 勾选的路径集合
  const [selected, setSelected] = useState<string[]>([]);

  // 初次读取当前源顺序模式
  useEffect(() => {
    void localLlmApi
      .networkOrder()
      .then((res) => setOrderMode(res.order))
      .catch(() => undefined);
  }, []);

  // 执行网络体检
  const runProbe = useCallback(async () => {
    if (probing) return;
    setProbing(true);
    try {
      const report = await localLlmApi.networkProbe();
      setProbe(report);
    } catch {
      void message.error('网络体检失败');
    } finally {
      setProbing(false);
    }
  }, [probing]);

  // 应用下载源优先顺序
  const applyOrder = useCallback(
    async (mode: LocalLlmNetworkOrderMode) => {
      if (orderBusy) return;
      setOrderBusy(true);
      try {
        const res = await localLlmApi.networkOrder(mode);
        setOrderMode(res.order);
        void message.success('下载源优先顺序已更新');
      } catch {
        void message.error('设置源顺序失败');
      } finally {
        setOrderBusy(false);
      }
    },
    [orderBusy],
  );

  // 应用体检建议顺序
  const applySuggested = useCallback(async () => {
    const first = probe?.suggestedModelOrder[0];
    if (!first) return;
    await applyOrder(first === 'hf-mirror' ? 'mirror-first' : 'hf-first');
  }, [applyOrder, probe?.suggestedModelOrder]);

  // 扫描模型目录残留
  const runScan = useCallback(async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const result = await localLlmApi.cacheScan();
      setScan(result);
      setSelected(result.items.map((item) => item.relativePath));
    } catch {
      void message.error('残留扫描失败（请确认已选择模块）');
    } finally {
      setScanning(false);
    }
  }, [scanning]);

  // 清理勾选残留
  const runClean = useCallback(async () => {
    if (cleaning || selected.length === 0) return;
    setCleaning(true);
    try {
      const res = await localLlmApi.cacheClean(selected);
      void message.success(`已清理 ${res.removed.length} 个残留文件，释放 ${formatBytes(res.freedBytes)}`);
      await runScan();
    } catch {
      void message.error('清理失败');
    } finally {
      setCleaning(false);
    }
  }, [cleaning, runScan, selected]);

  // 切换勾选某项
  const toggleItem = useCallback((rel: string, checked: boolean) => {
    setSelected((prev) => (checked ? [...new Set([...prev, rel])] : prev.filter((p) => p !== rel)));
  }, []);

  const orderLabel =
    orderMode === 'mirror-first' ? '镜像站优先' : orderMode === 'hf-first' ? '主站优先' : '自动（主站优先，失败回退镜像）';

  return (
    <>
      <SettingsCard>
        <CardTitle>网络源体检</CardTitle>
        <FieldRow>
          <FieldText>
            <strong>模型下载源优先顺序</strong>
            <span>当前：{orderLabel}；体检只发极小请求，不会下载模型权重</span>
          </FieldText>
          <Button type="primary" icon={<ReloadOutlined />} loading={probing} disabled={probing} onClick={() => void runProbe()}>
            开始体检
          </Button>
        </FieldRow>
        {probe ? (
          <>
            {probe.sources.map((s) => (
              <FieldRow key={s.id}>
                <FieldText>
                  <strong>{s.label}</strong>
                  <span>{s.url}</span>
                </FieldText>
                <ChipPill $tone={s.ok ? 'success' : 'danger'}>
                  {s.ok ? `可用 · ${s.latencyMs} ms` : `不可达${s.error ? `（${s.error}）` : ''}`}
                </ChipPill>
              </FieldRow>
            ))}
            <div>
              <Button size="small" shape="round" loading={orderBusy} disabled={orderBusy} onClick={() => void applySuggested()}>
                应用建议顺序（{probe.suggestedModelOrder[0] === 'hf-mirror' ? '镜像优先' : '主站优先'}）
              </Button>{' '}
              <Button size="small" shape="round" disabled={orderBusy} onClick={() => void applyOrder('auto')}>
                恢复自动
              </Button>
            </div>
          </>
        ) : null}
      </SettingsCard>

      <SettingsCard>
        <CardTitle>磁盘残留清理</CardTitle>
        <FieldRow>
          <FieldText>
            <strong>清理下载中断残留与旧备份</strong>
            <span>只识别 .aria2、.part 未完成文件与 .backup 备份；绝不触碰 .gguf 模型权重</span>
          </FieldText>
          <Button loading={scanning} disabled={scanning} onClick={() => void runScan()}>
            扫描残留
          </Button>
        </FieldRow>
        {scan ? (
          scan.items.length === 0 ? (
            <FieldText>
              <span>没有发现可清理的残留文件，模型目录很干净。</span>
            </FieldText>
          ) : (
            <>
              {scan.items.map((item) => (
                <FieldRow key={item.relativePath}>
                  <Checkbox
                    checked={selected.includes(item.relativePath)}
                    onChange={(e) => toggleItem(item.relativePath, e.target.checked)}
                  >
                    <span>{item.relativePath}</span>
                  </Checkbox>
                  <span>{formatBytes(item.sizeBytes)}</span>
                </FieldRow>
              ))}
              <div>
                <Popconfirm
                  title={`确认删除勾选的 ${selected.length} 个残留文件？`}
                  okText="清理"
                  cancelText="取消"
                  onConfirm={() => void runClean()}
                >
                  <Button danger icon={<DeleteOutlined />} loading={cleaning} disabled={cleaning || selected.length === 0}>
                    清理选中（{selected.length}）
                  </Button>
                </Popconfirm>
              </div>
            </>
          )
        ) : null}
      </SettingsCard>
    </>
  );
}
