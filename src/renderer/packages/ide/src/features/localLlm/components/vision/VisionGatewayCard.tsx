/**
 * 对外接入面板：开启本地视觉理解 MCP 服务，向外提供 HTTP / stdio 配置与标准 SKILL.md 技能包。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, InputNumber, Select } from 'antd';
import { CopyOutlined, PlayCircleOutlined, StopOutlined, FolderOpenOutlined, DownloadOutlined, DeleteOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { useVisionGateway } from '../../hooks/useVisionGateway';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { ChipPill, Eyebrow } from '../../theme/plinthShell.styles';
import { MetaLine, NoticeBar, PlinthCard, CardHead } from '../plinth/plinthPage.styles';

// 双列网格
const GateGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 16px;
  @media (max-width: 1150px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

// 小面板
const GateBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 18px;
  border: 1px solid ${theme.borderSoft};
  background: ${theme.background};
`;

// 行容器
const RowLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

// 工具条目
const ToolLine = styled.div`
  padding: 8px 10px;
  border-radius: 12px;
  background: ${theme.overlay};
  font-size: 12.5px;
  color: ${theme.textPrimary};

  span {
    display: block;
    color: ${theme.textMuted};
    font-size: 11.5px;
    margin-top: 2px;
  }
`;

// 代码预览块
const CodePre = styled.pre`
  margin: 0;
  max-height: 160px;
  overflow: auto;
  padding: 10px 12px;
  border-radius: 12px;
  background: ${theme.overlay};
  border: 1px solid ${theme.borderSoft};
  font-size: 11.5px;
  line-height: 1.55;
  color: ${theme.textSecondary};
  white-space: pre-wrap;
  word-break: break-all;
`;

// 对外 MCP / Skill 面板
export function VisionGatewayCard(): ReactElement {
  const g = useVisionGateway();
  // 读取界面翻译函数
  const t = useLocalLlmT();
  const [configTab, setConfigTab] = useState<'http' | 'stdio'>('http');
  const s = g.status;

  return (
    <PlinthCard>
      <CardHead>
        <h2>{t('llm.对外 MCP / Skill 接入')}</h2>
      </CardHead>
      <MetaLine>
        {t('llm.把本地已部署的视觉理解能力作为标准 MCP 服务和 Skill 包开放给外部客户端（Claude Desktop、Cursor、其它 Agent 等）调用。')}
      </MetaLine>
      {g.notice ? <NoticeBar>{g.notice}</NoticeBar> : null}
      {g.error ? <NoticeBar>{t('llm.操作失败：{{p0}}', { p0: g.error })}</NoticeBar> : null}

      <GateGrid>
        <GateBox>
          <RowLine>
            <Eyebrow>{t('llm.本地 MCP 服务')}</Eyebrow>
            <ChipPill $tone={s?.running ? 'success' : 'neutral'}>{s?.running ? t('llm.运行中') : t('llm.未启动')}</ChipPill>
          </RowLine>
          <RowLine>
            <span>{t('llm.监听端口')}</span>
            <InputNumber
              min={0}
              max={65535}
              value={g.portInput}
              onChange={(v) => g.setPortInput(typeof v === 'number' ? v : 0)}
              disabled={g.busy !== null || Boolean(s?.running)}
            />
            <Button
              type="primary"
              shape="round"
              icon={<PlayCircleOutlined />}
              loading={g.busy === 'start'}
              disabled={g.busy !== null || Boolean(s?.running)}
              onClick={g.start}
            >
              {s?.running ? t('llm.服务运行中') : t('llm.启动 MCP 服务')}
            </Button>
            <Button
              shape="round"
              icon={<StopOutlined />}
              loading={g.busy === 'stop'}
              disabled={g.busy !== null || !s?.running}
              onClick={g.stop}
            >
              {t('llm.停止')}
            </Button>
          </RowLine>
          {s?.running && s.url ? (
            <RowLine>
              <MetaLine>{t('llm.接入地址：{{p0}}', { p0: s.url })}</MetaLine>
              <Button size="small" icon={<CopyOutlined />} disabled={g.busy !== null} onClick={() => void g.copyText(s.url as string, t('llm.MCP 接入地址'))}>
                {t('llm.复制地址')}
              </Button>
            </RowLine>
          ) : null}
          <MetaLine>{t('llm.对外开放 {{p0}} 个 MCP 工具（外部调用时自动驱动本地视觉模型，未加载会自动加载）：', { p0: s?.tools.length ?? 4 })}</MetaLine>
          {(s?.tools ?? []).map((t) => (
            <ToolLine key={t.name}>
              {t.name}
              <span>{t.description}</span>
            </ToolLine>
          ))}
        </GateBox>

        <GateBox>
          <RowLine>
            <Button size="small" type={configTab === 'http' ? 'primary' : 'default'} disabled={g.busy !== null} onClick={() => setConfigTab('http')}>
              {t('llm.HTTP MCP 配置')}
            </Button>
            <Button size="small" type={configTab === 'stdio' ? 'primary' : 'default'} disabled={g.busy !== null} onClick={() => setConfigTab('stdio')}>
              {t('llm.stdio 启动配置')}
            </Button>
            <Button
              size="small"
              icon={<CopyOutlined />}
              loading={g.busy === 'copy'}
              disabled={g.busy !== null || !s}
              onClick={() => void g.copyText(configTab === 'http' ? s?.httpConfig ?? '' : s?.stdioConfig ?? '', configTab === 'http' ? t('llm.HTTP MCP 配置') : t('llm.stdio MCP 配置'))}
            >
              {t('llm.复制配置')}
            </Button>
          </RowLine>
          <CodePre>{configTab === 'http' ? (s?.httpConfig ?? t('llm.正在读取配置…')) : (s?.stdioConfig ?? t('llm.正在读取配置…'))}</CodePre>
          <ExternalClientWriteRow />
          <MetaLine>
            {t('llm.外部客户端（Claude Desktop、Cursor 等）把上面 JSON 合入自己的 mcpServers 配置即可调用本地视觉能力；stdio 方式要求本机已启动上面的 MCP 服务。')}
          </MetaLine>
          <MetaLine>
            {t('llm.Skill 包状态：{{p0}}', { p0: s?.skillInstalled ? t('llm.已安装到本应用 Skills 库') : t('llm.未安装到本应用 Skills 库') })}
          </MetaLine>
          <RowLine>
            <Button icon={<FolderOpenOutlined />} loading={g.busy === 'export'} disabled={g.busy !== null} onClick={() => void g.skillAction('export')}>
              {t('llm.导出 Skill 文件夹')}
            </Button>
            <Button type="primary" icon={<DownloadOutlined />} loading={g.busy === 'install'} disabled={g.busy !== null} onClick={() => void g.skillAction('install')}>
              {s?.skillInstalled ? t('llm.更新到本应用 Skills 库') : t('llm.安装到本应用 Skills 库')}
            </Button>
            {s?.skillInstalled ? (
              <Button danger icon={<DeleteOutlined />} loading={g.busy === 'uninstall'} disabled={g.busy !== null} onClick={() => void g.skillAction('uninstall')}>
                {t('llm.卸载')}
              </Button>
            ) : null}
          </RowLine>
        </GateBox>
      </GateGrid>
    </PlinthCard>
  );
}

// 一键把当前视觉 MCP 服务配置合并写入外部客户端配置文件（自动备份）
function ExternalClientWriteRow(): ReactElement {
  // 读取界面翻译函数
  const t = useLocalLlmT();
  const [target, setTarget] = useState('claude-desktop');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <RowLine>
        <Select
          size="small"
          value={target}
          disabled={busy}
          options={[
            { value: 'claude-desktop', label: 'Claude Desktop' },
            { value: 'claude-code', label: 'Claude Code' },
            { value: 'cursor', label: 'Cursor' },
          ]}
          onChange={setTarget}
        />
        <Button
          size="small"
          loading={busy}
          disabled={busy}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            setNote(null);
            localLlmApi.visionClientConfigInstall({ target })
              .then((r) => {
                setNote(r.ok
                  ? t('llm.已合并写入 {{p0}}（原文件已备份 .bak），请重启该客户端使配置生效。', { p0: r.path })
                  : t('llm.写入失败：{{p0}}', { p0: r.error ?? t('llm.未知原因') }));
              })
              .catch(() => setNote(t('llm.写入配置失败')))
              .finally(() => setBusy(false));
          }}
        >
          {t('llm.一键写入所选客户端配置')}
        </Button>
      </RowLine>
      {note ? <MetaLine>{note}</MetaLine> : null}
    </>
  );
}
