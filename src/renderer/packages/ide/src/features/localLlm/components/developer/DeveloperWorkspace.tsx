/**
 * 开发者页：本地 API 服务器（OpenAI 兼容）设置、启停状态与请求日志。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type {
  ApiRequestLog,
  ApiServerSettings,
  ApiServerStatus,
} from '../../../../../../../../shared/localLlm/apiServer';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../../../../../shared/localLlm/apiServer';
import type {
  PhonePairing,
  PhoneStatus,
} from '../../../../../../../../shared/localLlm/phone';
import { localLlmApi } from '../../apis/localLlmApi';
import { Wrap, Column, Row, Hint, Card } from './developerWorkspaceStyled';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { DeveloperLogCard } from './DeveloperLogCard';
import { DeveloperPhoneCard } from './DeveloperPhoneCard';
import { DeveloperSettingsCard } from './DeveloperSettingsCard';

// 开发者工作区
export function DeveloperWorkspace(): ReactElement {
  // 设置
  const [settings, setSettings] = useState<ApiServerSettings>(DEFAULT_API_SERVER_SETTINGS);
  // 状态
  const [status, setStatus] = useState<ApiServerStatus>({ running: false, port: null, address: null });
  // 日志
  const [logs, setLogs] = useState<ApiRequestLog[]>([]);
  // 手机访问状态
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  // 配对信息
  const [pairing, setPairing] = useState<PhonePairing | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 辅助操作进行中（刷新 / 记录 / 断开）
  const [opsBusy, setOpsBusy] = useState(false);
  // 写作训练记录概况
  const [records, setRecords] = useState<{
    count: number;
    bytes: number;
    lastAt: number | null;
    file: string;
    journal?: { lines: number; file: string };
  } | null>(null);
  // 导出结果
  const [exported, setExported] = useState<string | null>(null);

  // 导出训练记录
  const exportRecords = useCallback(async () => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      const result = await localLlmApi.writingRecordsExport();
      setExported(`${result.file}（${result.count} 条）`);
    } catch {
      setMessage('导出失败');
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy]);

  // 清空训练记录
  const clearRecords = useCallback(async () => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      await localLlmApi.writingRecordsClear();
      setRecords(await localLlmApi.writingRecordsInfo());
      setExported(null);
      setMessage('已清空训练记录');
    } catch {
      setMessage('清空失败');
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy]);

  // 读取状态与日志
  const refresh = useCallback(async () => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      setStatus(await localLlmApi.apiServerStatus());
      setLogs(await localLlmApi.apiServerLogs());
      setPhone(await localLlmApi.phoneStatus());
      setRecords(await localLlmApi.writingRecordsInfo());
    } catch {
      setMessage('无法读取服务器状态');
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy]);

  // 切换手机访问
  const setPhoneEnabled = useCallback(async (enabled: boolean) => {
    try {
      setPhone(await localLlmApi.phoneSetEnabled(enabled));
      setPairing(null);
    } catch {
      setMessage('无法切换手机访问');
    }
  }, []);

  // 读取配对链接
  const loadPairing = useCallback(async () => {
    try {
      setPairing(await localLlmApi.phonePairing());
    } catch {
      setMessage('手机访问未就绪，无法生成配对链接');
    }
  }, []);

  // 轮换配对码
  const rotateToken = useCallback(async () => {
    try {
      setPairing(await localLlmApi.phoneNewToken());
      setPhone(await localLlmApi.phoneStatus());
    } catch {
      setMessage('无法生成新的配对码');
    }
  }, []);

  // 断开一个手机
  const disconnectPhone = useCallback(async (clientId: string) => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      await localLlmApi.phoneDisconnect(clientId);
      setPhone(await localLlmApi.phoneStatus());
    } catch {
      setMessage('断开失败');
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy]);

  // 打开时读取
  useEffect(() => {
    void localLlmApi
      .apiServerSettingsGet()
      .then(setSettings)
      .catch(() => undefined);
    void refresh();
  }, [refresh]);

  // 保存设置
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.apiServerSettingsSave(settings));
      setMessage('设置已保存');
    } catch {
      setMessage('保存失败');
    } finally {
      setBusy(false);
    }
  }, [busy, settings]);

  // 启动
  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await localLlmApi.apiServerSettingsSave(settings);
      setStatus(await localLlmApi.apiServerStart());
      setMessage('服务器已启动');
    } catch {
      setMessage('启动失败（端口可能被占用）');
    } finally {
      setBusy(false);
    }
  }, [busy, settings]);

  // 停止
  const stop = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setStatus(await localLlmApi.apiServerStop());
      setMessage('服务器已停止');
    } catch {
      setMessage('停止失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  return (
    <Wrap>
      <Column>
          <Eyebrow>本机接口 · OpenAI 与 Anthropic 兼容</Eyebrow>
          <ViewTitle>开发者</ViewTitle>
        <Card>
          <Row>
            <strong>本地 API 服务器</strong>
            <Hint>{status.running ? `运行中 · ${status.address}` : '未运行'}</Hint>
            {status.running ? (
              <Button size="small" danger loading={busy} onClick={() => void stop()}>
                停止
              </Button>
            ) : (
              <Button size="small" type="primary" loading={busy} onClick={() => void start()}>
                启动
              </Button>
            )}
            <Button size="small" loading={busy} disabled={busy} onClick={() => void save()}>
              保存设置
            </Button>
            <Button size="small" loading={opsBusy} disabled={opsBusy} onClick={() => void refresh()}>
              刷新日志
            </Button>
          </Row>
          <Hint>
            其他程序可用 OpenAI 兼容接口访问本机模型：GET /v1/models（含 /models 别名与 /v1/models/&lt;id&gt;），POST
            /v1/chat/completions 与 /v1/completions（支持 stream）；也支持 Anthropic 格式：POST /v1/messages（含流式）与
            /v1/messages/count_tokens。
          </Hint>
          {message ? <Hint>{message}</Hint> : null}
        </Card>
        <DeveloperSettingsCard
          settings={settings}
          onPatch={(patch) => setSettings((previous) => ({ ...previous, ...patch }))}
        />
        <DeveloperLogCard logs={logs} />
        <DeveloperPhoneCard
          phone={phone}
          pairingUrl={pairing?.url ?? null}
          busy={opsBusy}
          onToggle={(checked) => void setPhoneEnabled(checked)}
          onLoadPairing={() => void loadPairing()}
          onRotate={() => void rotateToken()}
          onDisconnect={(id) => void disconnectPhone(id)}
        />
        <Card>
          <Row>
            <strong>写作训练记录</strong>
            <Hint>
              {records
                ? `${records.count} 条 · ${Math.round(records.bytes / 1024)} KB${
                    records.lastAt ? ` · 最近 ${new Date(records.lastAt).toLocaleString()}` : ''
                  }${records.journal ? ` · 流水 ${records.journal.lines} 行` : ''}`
                : '未读取'}
            </Hint>
            <Button size="small" loading={opsBusy} disabled={opsBusy} onClick={() => void exportRecords()}>
              导出 JSONL
            </Button>
            <Button size="small" loading={opsBusy} disabled={opsBusy} onClick={() => void clearRecords()}>
              清空
            </Button>
          </Row>
          {exported ? <Hint>已导出：{exported}</Hint> : null}
          <Hint>每次成功的写作请求（提示词与输出）都会记在这里，可用于整理训练数据。</Hint>
        </Card>
      </Column>
    </Wrap>
  );
}
