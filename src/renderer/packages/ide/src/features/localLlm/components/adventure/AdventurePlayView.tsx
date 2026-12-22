/**
 * Adventure 游玩视图：段落路径、选项、自由行动输入、重试与状态面板。
 */
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm, Tag } from 'antd';
import {
  ArrowLeftOutlined,
  CopyOutlined,
  DeleteOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import {
  pathTo,
  type AdventureJob,
  type AdventureNode,
} from '../../../../../../../../shared/localLlm/adventure';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { ModeReloadBar } from '../ModeReloadBar';
import type { AdventureWorkspaceController } from '../../hooks/useAdventureWorkspace';
import { localLlmApi } from '../../apis/localLlmApi';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 标题
const Title = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 状态文字
const Status = styled.span`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 主体
const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px;
`;

// 内容列
const Column = styled.div`
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 段落
const Passage = styled.article`
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  line-height: 1.75;
`;

// 步骤说明
const Step = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  font-style: italic;
  border-left: 2px solid ${theme.border};
  padding-left: 10px;
`;

// 选项列表
const ChoiceList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 操作行
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示条
const Notice = styled.div`
  padding: 8px 12px;
  border-radius: var(--void-radius-sm);
  border: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-sm);
`;

// 错误条
const ErrorNotice = styled(Notice)`
  border-color: ${theme.danger};
  color: ${theme.danger};
  background: ${theme.dangerSoft};
`;

// 状态面板
const StatePanel = styled.section`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  padding: 10px 14px;
  background: ${theme.panel};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 完结标记
const EndTag = styled(Tag)`
  margin-left: 8px;
`;

// 游玩视图属性
interface AdventurePlayViewProps {
  // 窗口状态
  state: AdventureWorkspaceController;
}

// 任务状态文字
function jobStatusText(job: AdventureJob): string {
  switch (job.status) {
    case 'queued':
    case 'preparing':
      return '正在准备…';
    case 'waiting':
      return '模型正在阅读故事…';
    case 'writing':
      return '正在写段落…';
    case 'choosing':
      return '正在生成选项…';
    case 'done':
      return '完成';
    case 'stopped':
      return '已停止';
    case 'error':
      return `出错：${job.error ?? '未知错误'}`;
    default:
      return '';
  }
}

// 步骤文字
function stepText(node: AdventureNode): string {
  if (node.input.kind === 'choice') return `你选择：${node.input.text}`;
  if (node.input.kind === 'action') return `你：${node.input.text}`;
  return '';
}

// 游玩视图
export function AdventurePlayView(props: AdventurePlayViewProps): ReactElement {
  const { state } = props;
  const adv = state.adv;
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // 导出中
  const [exporting, setExporting] = useState(false);

  // 当前路径
  const path = useMemo(
    () => (adv ? pathTo(adv, state.position) : []),
    [adv, state.position],
  );
  // 当前节点
  const node = state.position && adv ? adv.nodes[state.position] : undefined;
  // 任务是否运行中
  const running =
    state.job !== null &&
    ['queued', 'preparing', 'waiting', 'writing', 'choosing'].includes(state.job.status);

  // 提交自由行动
  const submitAction = useCallback(() => {
    const text = typed.trim();
    if (!text || running || !node) return;
    setTyped('');
    void state.play({ kind: 'action', text });
  }, [node, running, state, typed]);

  // 复制 Markdown 导出
  const exportStory = useCallback(async () => {
    if (!adv) return;
    if (exporting) return;
    setExporting(true);
    try {
      const result = await localLlmApi.adventureExport(adv.id, state.position);
      await navigator.clipboard.writeText(result.markdown);
      setMessage(`已把《${adv.setup.title}》的 Markdown 复制到剪贴板（${result.fileName}）`);
    } catch {
      setMessage('导出失败');
    } finally {
      setExporting(false);
    }
  }, [adv, exporting, state.position]);

  if (!adv) {
    return <Wrap />;
  }

  return (
    <Wrap>
      <Header>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ArrowLeftOutlined />}
          title="返回冒险列表"
          aria-label="返回冒险列表"
          onClick={state.close}
        />
        <Title>{adv.setup.title}</Title>
        {state.job ? <Status>{jobStatusText(state.job)}</Status> : null}
        {running ? (
          <Button
            size="small"
            icon={<StopOutlined />}
            onClick={() => {
              void state.abort();
            }}
          >
            停止
          </Button>
        ) : null}
        <Button
          size="small"
          icon={<CopyOutlined />}
          title="导出并复制全篇"
          aria-label="复制导出"
          loading={exporting}
          disabled={exporting}
          onClick={() => void exportStory()}
        >
          复制导出
        </Button>
      </Header>
      <ModeReloadBar mode="adventure" modelId={adv.setup.modelId} />
      <Body>
        <Column>
          {path.map((item, index) => (
            <div key={item.id}>
              {index > 0 ? <Step>{stepText(item)}</Step> : null}
              <Passage>{item.text}</Passage>
            </div>
          ))}
          {state.job?.warnings.map((warning) => (
            <Notice key={warning}>{warning}</Notice>
          ))}
          {state.job?.status === 'error' ? (
            <ErrorNotice>{state.job.error ?? '生成失败'}</ErrorNotice>
          ) : null}
          {state.error ? <ErrorNotice>{state.error}</ErrorNotice> : null}
          {message ? <Notice>{message}</Notice> : null}
          {node && !running ? (
            node.ended ? (
              <Notice>故事在这里结束了。你可以输入行动继续，或回到前面的段落。</Notice>
            ) : (
              <ChoiceList>
                {node.choices.map((choice) => (
                  <Button
                    key={choice.id}
                    onClick={() => {
                      void state.choose(choice.id, choice.text);
                    }}
                  >
                    {choice.text}
                  </Button>
                ))}
              </ChoiceList>
            )
          ) : null}
          {node ? (
            <>
              <ActionRow>
                <Input
                  value={typed}
                  placeholder="或者输入你要做什么…"
                  disabled={running}
                  onChange={(event) => setTyped(event.target.value)}
                  onPressEnter={submitAction}
                />
                <Button
                  type="primary"
                  loading={running}
                  disabled={running || !typed.trim()}
                  onClick={submitAction}
                >
                  行动
                </Button>
              </ActionRow>
              <ActionRow>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  disabled={running}
                  onClick={() => {
                    void state.retry(node.id, 'passage');
                  }}
                >
                  重写这一段
                </Button>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  disabled={running}
                  onClick={() => {
                    void state.retry(node.id, 'choices');
                  }}
                >
                  重新生成选项
                </Button>
                {node.parentId !== null ? (
                  <Popconfirm
                    title="删除这个分支？"
                    description="这个段落及其后的所有段落都会被删除。"
                    okText="删除"
                    cancelText="取消"
                    onConfirm={() => {
                      if (!adv) return;
                      void localLlmApi
                        .adventureDeleteBranch(adv.id, node.id, node.rev)
                        .then(() => state.open(adv.id))
                        .catch(() => setMessage('删除分支失败'));
                    }}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} disabled={running}>
                      删除分支
                    </Button>
                  </Popconfirm>
                ) : null}
                {node.parentId !== null && adv.nodes[node.parentId] ? (
                  <Button
                    size="small"
                    onClick={() => state.go(node.parentId as string)}
                  >
                    返回上一段
                  </Button>
                ) : null}
              </ActionRow>
              <StatePanel>
                <div>
                  物品：{node.state.inventory.length ? node.state.inventory.join('、') : '无'}
                </div>
                <div>
                  属性：
                  {Object.keys(node.state.stats).length
                    ? Object.entries(node.state.stats)
                        .map(([key, value]) => `${key} ${value}`)
                        .join('、')
                    : '无'}
                </div>
                <div>
                  事实：{node.state.flags.length ? node.state.flags.join('、') : '无'}
                  {node.ended ? <EndTag>已完结</EndTag> : null}
                </div>
              </StatePanel>
            </>
          ) : null}
          {!node && !running ? (
            <Notice>还没有段落。点击开始来写开篇。</Notice>
          ) : null}
          {!node && !running ? (
            <Button
              type="primary"
              onClick={() => {
                void state.play({ kind: 'start' });
              }}
            >
              开始开篇
            </Button>
          ) : null}
        </Column>
      </Body>
    </Wrap>
  );
}
