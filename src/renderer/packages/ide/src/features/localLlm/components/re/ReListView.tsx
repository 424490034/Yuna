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
  return (
    <Wrap>
      <Scroll>
        <Column>
          <PageHead>
            <PageTitle>Reverse Engineering</PageTitle>
            <PageDesc>
              用本地模型和 REA 工具分析程序。会话会被记录；完成后可评定结果，并导出轨迹作为训练数据。
            </PageDesc>
            {props.overview ? (
              <PageDesc>
                共 {props.overview.counts.total} 个会话 · 已解决 {props.overview.counts.solved} · 克隆{' '}
                {props.overview.counts.clone} · 工具轮 {props.overview.counts.toolRounds}
                {props.overview.models.length ? ` · 常用模型 ${props.overview.models[0].model}` : ''}
              </PageDesc>
            ) : null}
          </PageHead>
          <ToolRow>
            <Dot $ok={props.toolCount !== null && props.toolCount > 0} />
            <span>
              {props.toolCount === null
                ? '正在读取 REA MCP 工具…'
                : props.toolCount > 0
                  ? `REA 工具：${props.toolCount} 个可用`
                  : '未检测到 REA MCP 工具：请在 MCP 设置中配置 REA 服务器（工具名以 rea__ 开头）。'}
            </span>
          </ToolRow>
          <Row>
            <Button type="primary" icon={<PlusOutlined />} onClick={props.onNew}>
              新建会话
            </Button>
            <Button icon={<ExperimentOutlined />} onClick={props.onPractice}>
              练习
            </Button>
            <Button
              icon={<DownloadOutlined />}
              title="导出全部轨迹为 JSONL"
              aria-label="导出轨迹"
              loading={props.exporting}
              disabled={props.exporting}
              onClick={props.onExport}
            >
              导出轨迹
            </Button>
            <Button icon={<SettingOutlined />} onClick={props.onSettings}>
              设置
            </Button>
          </Row>
          {props.error ? <ErrorText>{props.error}</ErrorText> : null}
          {props.exportMessage ? <Hint>{props.exportMessage}</Hint> : null}
          <Card>
            <CardHead>
              <CardTitle>会话</CardTitle>
              <CardMeta>{props.sessions.length} 个</CardMeta>
            </CardHead>
            {props.sessions.length === 0 ? (
              <Empty>还没有逆向会话。点击“新建会话”开始。</Empty>
            ) : (
              props.sessions.map((item) => (
                <SessionRow key={item.id}>
                  <SessionMain>
                    <SessionTitle>{item.title}</SessionTitle>
                    <SessionMeta>
                      {item.messageCount} 条消息 ·{' '}
                      {OUTCOME_OPTIONS.find((option) => option.value === item.outcome)?.label ??
                        '未评定'}
                      {item.target ? ` · ${item.target}` : ''}
                    </SessionMeta>
                  </SessionMain>
                  <Button size="small" loading={props.opening} disabled={props.opening} onClick={() => props.onOpen(item.id)}>
                    打开
                  </Button>
                  <Popconfirm
                    title="删除这个会话？"
                    okText="删除"
                    cancelText="取消"
                    onConfirm={() => props.onDelete(item.id)}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      icon={<DeleteOutlined />}
                      title="删除会话"
                      aria-label={`删除会话 ${item.title}`}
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
