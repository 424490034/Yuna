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
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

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

// 新建区：标题输入独占一行
const CreateRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 新建区操作行
const CreateActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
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
  padding: 12px 14px 12px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 22px;
  background: ${theme.background};
  transition:
    border-color 0.15s ease,
    background 0.15s ease;

  &:hover,
  &:focus-within {
    border-color: ${theme.accent};
    background: ${theme.hover};
  }
`;

// 项目打开区：与删除操作同级，避免确认框点击冒泡到打开行为
const ProjectOpenArea = styled.button`
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }
`;

// 项目操作区：删除按钮的确认框不再位于打开按钮内部
const ProjectActions = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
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
const Count = styled.span`
  display: block;
  flex-shrink: 0;
  text-align: right;
`;

// 项目信息
const Info = styled.span`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
`;

// 项目标题
const RowTitle = styled.span`
  display: block;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-semibold);
  overflow-wrap: anywhere;
`;

// 次要信息
const Meta = styled.span`
  display: block;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 右侧计数：等宽数字
const CountNumber = styled.span`
  display: block;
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
  // 翻译函数
  const t = useLocalLlmT();
  const { state } = props;
  // 新项目标题
  const [title, setTitle] = useState('');
  // 回收站窗口是否打开
  const [trashOpen, setTrashOpen] = useState(false);

  return (
    <Wrap>
      <Column>
        <div>
          <Eyebrow>{t('llm.小说工坊 · Markdown 项目')}</Eyebrow>
          <ViewTitle>{t('llm.写作')}</ViewTitle>
          <Intro>
            {t('llm.用本地模型写小说。一个项目就是一个纯 Markdown 文件夹：正文、设定集与大纲；可以让模型起草、续写、改写与检查。')}
          </Intro>
        </div>
        <NewPanel>
          <strong>{t('llm.开一个新故事')}</strong>
          <CreateRow>
            <Input
              value={title}
              placeholder={t('llm.新小说标题')}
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
            <CreateActions>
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
                {t('llm.新建项目')}
              </Button>
              <Button icon={<DeleteOutlined />} onClick={() => setTrashOpen(true)}>
                {t('llm.回收站')}
              </Button>
            </CreateActions>
          </CreateRow>
        </NewPanel>
        <PlinthCard>
          <SectionTitle>{t('llm.你的写作项目')}</SectionTitle>
          {!state.loaded ? (
            <Meta>{t('llm.正在读取…')}</Meta>
          ) : state.list.length === 0 ? (
            <Empty>{t('llm.还没有写作项目。输入标题新建一个。')}</Empty>
          ) : (
            <List>
              {state.list.map((item) => (
                <ProjectCard key={item.id}>
                  <ProjectOpenArea
                    type="button"
                    disabled={state.busy}
                    onClick={() => {
                      if (!state.busy) void state.openProject(item.id);
                    }}
                  >
                    <ProjectIcon>
                      <BookOutlined />
                    </ProjectIcon>
                    <Info>
                      <RowTitle>{item.title}</RowTitle>
                      <Meta>
                        {t('llm.{{p0}} 章 · {{p1}} 个场景', {
                          p0: item.chapterCount,
                          p1: item.sceneCount,
                        })}
                      </Meta>
                    </Info>
                    <Count>
                      <CountNumber>
                        {t('llm.{{p0}} 字', { p0: item.wordCount.toLocaleString('en-US') })}
                      </CountNumber>
                      <Meta>{formatDate(item.updatedAt)}</Meta>
                    </Count>
                  </ProjectOpenArea>
                  <ProjectActions>
                    <Popconfirm
                      title={t('llm.删除这个写作项目？')}
                      description={t('llm.项目会移入回收站，可随时恢复。')}
                      okText={t('llm.移入回收站')}
                      cancelText={t('llm.取消')}
                      onConfirm={() => {
                        void state.deleteProject(item.id);
                      }}
                    >
                      <Button
                        type="text"
                        shape="circle"
                        size="small"
                        icon={<DeleteOutlined />}
                        title={t('llm.删除项目')}
                        aria-label={t('llm.删除项目 {{p0}}', { p0: item.title })}
                      />
                    </Popconfirm>
                  </ProjectActions>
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
