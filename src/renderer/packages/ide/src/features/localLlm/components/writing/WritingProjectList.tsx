/**
 * Writing 项目列表：新建、打开与删除写作项目。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm } from 'antd';
import { BookOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { PlinthCard } from '../plinth/plinthPage.styles';
import type { WritingWorkspaceController } from '../../hooks/useWritingWorkspace';
import { WritingTrashDialog } from './WritingTrashDialog';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 40px 24px 48px;
`;

// 内容列
const Column = styled.div`
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

// 说明
const Intro = styled.p`
  margin: 0;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 新建行
const CreateRow = styled.div`
  display: flex;
  gap: 8px;
  max-width: 520px;
`;

// 列表
const List = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 14px;
`;

// 新建项目圆角面板
const NewPanel = styled(PlinthCard)`
  gap: 12px;
`;

// 分节标题
const SectionTitle = styled.div`
  margin-bottom: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-semibold);
  letter-spacing: 0.04em;
`;

// 项目卡片：悬停时高亮边框并轻微上浮
const ProjectCard = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 22px;
  background: ${theme.background};
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    transform 0.15s ease;

  &:hover,
  &:focus-visible {
    border-color: ${theme.accent};
    background: ${theme.hover};
    transform: translateY(-1px);
  }
`;

// 项目图标底座
const ProjectIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.overlay};
  color: ${theme.accent};
  font-size: 17px;
`;

// 右侧计数
const Count = styled.div`
  flex-shrink: 0;
  text-align: right;
`;

// 项目信息
const Info = styled.div`
  flex: 1;
  min-width: 0;
`;

// 项目标题
const RowTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-semibold);
  overflow-wrap: anywhere;
`;

// 次要信息
const Meta = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 右侧计数：等宽数字
const CountNumber = styled.div`
  color: ${theme.textPrimary};
  font-variant-numeric: tabular-nums;
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 空列表
const Empty = styled.div`
  padding: 32px 12px;
  text-align: center;
  color: ${theme.textMuted};
  border: 1px dashed ${theme.border};
  border-radius: var(--void-radius-md);
  font-size: var(--void-font-size-sm);
`;

// 项目列表属性
interface WritingProjectListProps {
  // 窗口状态
  state: WritingWorkspaceController;
}

// Writing 项目列表
export function WritingProjectList(props: WritingProjectListProps): ReactElement {
  const { state } = props;
  // 新项目标题
  const [title, setTitle] = useState('');
  // 回收站窗口是否打开
  const [trashOpen, setTrashOpen] = useState(false);

  return (
    <Wrap>
      <Column>
        <div>
          <Eyebrow>小说工坊 · Markdown 项目</Eyebrow>
          <ViewTitle>写作</ViewTitle>
          <Intro>
            用本地模型写小说。一个项目就是一个纯 Markdown 文件夹：正文、设定集与大纲；可以让模型起草、续写、改写与检查。
          </Intro>
        </div>
        <NewPanel>
          <strong>开一个新故事</strong>
        <CreateRow>
          <Input
            value={title}
            placeholder="新小说标题"
            disabled={state.busy}
            onChange={(event) => setTitle(event.target.value)}
            onPressEnter={() => {
              if (title.trim()) {
                void state.createProject(title.trim()).then((ok) => {
                  if (ok) setTitle('');
                });
              }
            }}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={state.busy}
            disabled={state.busy || !title.trim()}
            onClick={() => {
              void state.createProject(title.trim()).then((ok) => {
                if (ok) setTitle('');
              });
            }}
          >
            新建项目
          </Button>
          <Button icon={<DeleteOutlined />} onClick={() => setTrashOpen(true)}>
            回收站
          </Button>
        </CreateRow>
        </NewPanel>
        <PlinthCard>
          <SectionTitle>你的写作项目</SectionTitle>
          {!state.loaded ? (
            <Meta>正在读取…</Meta>
          ) : state.list.length === 0 ? (
            <Empty>还没有写作项目。输入标题新建一个。</Empty>
          ) : (
            <List>
              {state.list.map((item) => (
                <ProjectCard
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!state.busy) void state.openProject(item.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      if (!state.busy) void state.openProject(item.id);
                    }
                  }}
                >
                  <ProjectIcon>
                    <BookOutlined />
                  </ProjectIcon>
                  <Info>
                    <RowTitle>{item.title}</RowTitle>
                    <Meta>
                      {item.chapterCount} 章 · {item.sceneCount} 个场景
                    </Meta>
                  </Info>
                  <Count>
                    <CountNumber>{item.wordCount.toLocaleString('en-US')} 字</CountNumber>
                    <Meta>{formatDate(item.updatedAt)}</Meta>
                  </Count>
                  <Popconfirm
                    title="删除这个写作项目？"
                    description="项目会移入回收站，可随时恢复。"
                    okText="移入回收站"
                    cancelText="取消"
                    onConfirm={() => {
                      void state.deleteProject(item.id);
                    }}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      icon={<DeleteOutlined />}
                      title="删除项目"
                      aria-label={`删除项目 ${item.title}`}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </Popconfirm>
                </ProjectCard>
              ))}
            </List>
          )}
        </PlinthCard>
        {trashOpen ? (
          <WritingTrashDialog
            open={trashOpen}
            onClose={() => setTrashOpen(false)}
            onRestored={() => {
              void state.refreshList();
            }}
          />
        ) : null}
      </Column>
    </Wrap>
  );
}

// 格式化日期
function formatDate(value: number): string {
  const date = new Date(value);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
