/**
 * Writing 项目列表：新建、打开与删除写作项目。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import type { WritingWorkspaceController } from '../../hooks/useWritingWorkspace';
import { WritingTrashDialog } from './WritingTrashDialog';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px;
`;

// 内容列
const Column = styled.div`
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// 标题
const Title = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 说明
const Intro = styled.p`
  margin: 0;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  line-height: 1.6;
`;

// 新建行
const CreateRow = styled.div`
  display: flex;
  gap: 8px;
  max-width: 480px;
`;

// 项目行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.panel};
`;

// 项目信息
const Info = styled.div`
  flex: 1;
  min-width: 0;
`;

// 项目标题
const RowTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  overflow-wrap: anywhere;
`;

// 次要信息
const Meta = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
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
          <Title>Writing</Title>
          <Intro>
            用本地模型写小说：按章节与场景组织大纲，场景正文保存为 Markdown；可以让模型起草一个场景或从当前正文续写。
          </Intro>
        </div>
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
          <Button onClick={() => setTrashOpen(true)}>回收站</Button>
        </CreateRow>
        <section>
          <Meta>你的写作项目</Meta>
          {!state.loaded ? (
            <Meta>正在读取…</Meta>
          ) : state.list.length === 0 ? (
            <Empty>还没有写作项目。输入标题新建一个。</Empty>
          ) : (
            <div>
              {state.list.map((item) => (
                <Row key={item.id}>
                  <Info>
                    <RowTitle>{item.title}</RowTitle>
                    <Meta>
                      {item.chapterCount} 章 · {item.sceneCount} 个场景 · {item.wordCount} 字
                    </Meta>
                  </Info>
                  <Button
                    size="small"
                    loading={state.busy}
                    disabled={state.busy}
                    onClick={() => {
                      void state.openProject(item.id);
                    }}
                  >
                    打开
                  </Button>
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
                    />
                  </Popconfirm>
                </Row>
              ))}
            </div>
          )}
        </section>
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
