/**
 * Reverse Engineering 的会话列表视图：总览、工具状态、入口按钮与会话卡片。
 */
import type { ReactElement } from 'react';
import { Button, Popconfirm } from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  PlusOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { ReOverview, ReSessionSummary } from '../../../../../../../../shared/localLlm/re';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { OUTCOME_OPTIONS } from './reWorkspaceHelpers';
import {
  Wrap,
  Scroll,
  Column,
  PageHead,
  PageTitle,
  PageDesc,
  ToolRow,
  Dot,
  Row,
  ErrorText,
  Hint,
  Card,
  CardHead,
  CardTitle,
  CardMeta,
  Empty,
  SessionRow,
  SessionMain,
  SessionTitle,
  SessionMeta,
} from './reWorkspaceStyled';

// 列表视图属性
interface ReListViewProps {
  overview: ReOverview | null;
  toolCount: number | null;
  error: string | null;
  exportMessage: string | null;
  sessions: ReSessionSummary[];
  opening: boolean;
  exporting: boolean;
  onNew: () => void;
  onPractice: () => void;
  onExport: () => void;
  onSettings: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

// 会话列表视图
export function ReListView(props: ReListViewProps): ReactElement {
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  return (
    <Wrap>
      <Scroll>
        <Column>
          <PageHead>
            <PageTitle>{t('llm.逆向')}</PageTitle>
            <PageDesc>
              {t(
                'llm.用本地模型和 REA 工具分析程序。会话会被记录；完成后可评定结果，并导出轨迹作为训练数据。',
              )}
            </PageDesc>
            {props.overview ? (
              <PageDesc>
                {t('llm.共 {{p0}} 个会话 · 已解决 {{p1}} · 克隆 {{p2}} · 工具轮 {{p3}}', {
                  p0: props.overview.counts.total,
                  p1: props.overview.counts.solved,
                  p2: props.overview.counts.clone,
                  p3: props.overview.counts.toolRounds,
                })}
                {props.overview.models.length
                  ? ` · ${t('llm.常用模型 {{p0}}', { p0: props.overview.models[0].model })}`
                  : ''}
              </PageDesc>
            ) : null}
          </PageHead>
          <ToolRow>
            <Dot $ok={props.toolCount !== null && props.toolCount > 0} />
            <span>
              {props.toolCount === null
                ? t('llm.正在读取 REA MCP 工具…')
                : props.toolCount > 0
                  ? t('llm.REA 工具：{{p0}} 个可用', { p0: props.toolCount })
                  : t(
                      'llm.未检测到 REA MCP 工具：请在 MCP 设置中配置 REA 服务器（工具名以 rea__ 开头）。',
                    )}
            </span>
          </ToolRow>
          <Row>
            <Button type="primary" icon={<PlusOutlined />} onClick={props.onNew}>
              {t('llm.新建会话')}
            </Button>
            <Button icon={<ExperimentOutlined />} onClick={props.onPractice}>
              {t('llm.练习')}
            </Button>
            <Button
              icon={<DownloadOutlined />}
              title={t('llm.导出全部轨迹为 JSONL')}
              aria-label={t('llm.导出轨迹')}
              loading={props.exporting}
              disabled={props.exporting}
              onClick={props.onExport}
            >
              {t('llm.导出轨迹')}
            </Button>
            <Button icon={<SettingOutlined />} onClick={props.onSettings}>
              {t('llm.设置')}
            </Button>
          </Row>
          {props.error ? <ErrorText>{props.error}</ErrorText> : null}
          {props.exportMessage ? <Hint>{props.exportMessage}</Hint> : null}
          <Card>
            <CardHead>
              <CardTitle>{t('llm.会话')}</CardTitle>
              <CardMeta>{t('llm.{{p0}} 个', { p0: props.sessions.length })}</CardMeta>
            </CardHead>
            {props.sessions.length === 0 ? (
              <Empty>{t('llm.还没有逆向会话。点击“新建会话”开始。')}</Empty>
            ) : (
              props.sessions.map((item) => (
                <SessionRow key={item.id}>
                  <SessionMain>
                    <SessionTitle>{item.title}</SessionTitle>
                    <SessionMeta>
                      {t('llm.{{p0}} 条消息', { p0: item.messageCount })} ·{' '}
                      {t(
                        'llm.' +
                          (OUTCOME_OPTIONS.find((option) => option.value === item.outcome)?.label ??
                            '未评定'),
                      )}
                      {item.target ? ` · ${item.target}` : ''}
                    </SessionMeta>
                  </SessionMain>
                  <Button size="small" loading={props.opening} disabled={props.opening} onClick={() => props.onOpen(item.id)}>
                    {t('llm.打开')}
                  </Button>
                  <Popconfirm
                    title={t('llm.删除这个会话？')}
                    okText={t('llm.删除')}
                    cancelText={t('llm.取消')}
                    onConfirm={() => props.onDelete(item.id)}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      icon={<DeleteOutlined />}
                      title={t('llm.删除会话')}
                      aria-label={t('llm.删除会话 {{p0}}', { p0: item.title })}
                    />
                  </Popconfirm>
                </SessionRow>
              ))
            )}
          </Card>
        </Column>
      </Scroll>
    </Wrap>
  );
}
