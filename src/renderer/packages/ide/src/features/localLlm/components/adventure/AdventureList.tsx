/**
 * Adventure 列表：已有冒险的打开、删除与新建入口。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Popconfirm } from 'antd';
import { CompassOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { PlinthCard, PageHeader, HeadActions } from '../plinth/plinthPage.styles';
import type { AdventureWorkspaceController } from '../../hooks/useAdventureWorkspace';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { NewAdventureDialog } from './NewAdventureDialog';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 40px 24px 48px;
`;

// 内容列
const Column = styled.div`
  max-width: 1120px;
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

// 冒险行：hover 高亮上浮的行卡
const Row = styled.div`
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

// 冒险图标底座
const RowIcon = styled.span`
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

// 冒险信息
const Info = styled.div`
  flex: 1;
  min-width: 0;
`;

// 冒险标题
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

// 空列表
const Empty = styled.div`
  padding: 32px 12px;
  text-align: center;
  color: ${theme.textMuted};
  border: 1px dashed ${theme.border};
  border-radius: var(--void-radius-md);
  font-size: var(--void-font-size-sm);
`;

// 冒险行堆叠
const ListStack = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 14px;
`;

// 区块标签
const SectionLabel = styled(Meta)`
  margin-bottom: 12px;
  font-size: 15px;
  color: ${theme.textPrimary};
  font-weight: 600;
`;

// 冒险列表属性
interface AdventureListProps {
  // 窗口状态
  state: AdventureWorkspaceController;
}

// 冒险列表
export function AdventureList(props: AdventureListProps): ReactElement {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 新建窗口是否打开
  const [creating, setCreating] = useState(false);
  const { state } = props;

  return (
    <Wrap>
      <Column>
        <PageHeader>
          <div>
            <Eyebrow>{t('llm.互动小说 · 分支保留')}</Eyebrow>
            <ViewTitle>{t('llm.冒险')}</ViewTitle>
            <Intro>
              {t('llm.用本地模型玩选择你自己的冒险。模型写一段故事并给出选项，你也可以输入自己的行动。每条分支都会保留，可以随时回头尝试另一种选择。')}
            </Intro>
          </div>
          <HeadActions>
            <Button type="primary" shape="round" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              {t('llm.新建冒险')}
            </Button>
          </HeadActions>
        </PageHeader>
        <PlinthCard>
          <SectionLabel>{t('llm.你的冒险')}</SectionLabel>
          {!state.loaded ? (
            <Meta>{t('llm.正在读取…')}</Meta>
          ) : state.list.length === 0 ? (
            <Empty>{t('llm.还没有冒险。点击“新建冒险”开始一个。')}</Empty>
          ) : (
            <ListStack>
              {state.list.map((item) => (
                <Row
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!state.busy) void state.open(item.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      if (!state.busy) void state.open(item.id);
                    }
                  }}
                >
                  <RowIcon>
                    <CompassOutlined />
                  </RowIcon>
                  <Info>
                    <RowTitle>
                      {item.title}
                      {item.ended ? t('llm.（已完结）') : ''}
                    </RowTitle>
                    <Meta>
                      {[item.genre, t('llm.{{p0}} 段', { p0: item.nodeCount }), t('llm.深度 {{p0}}', { p0: item.depth })]
                        .filter(Boolean)
                        .join(' · ')}
                    </Meta>
                  </Info>
                  <Popconfirm
                    title={t('llm.删除这个冒险？')}
                    description={t('llm.它的所有分支都会一起删除。')}
                    okText={t('llm.删除')}
                    cancelText={t('llm.取消')}
                    onConfirm={() => {
                      void state.remove(item.id);
                    }}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      icon={<DeleteOutlined />}
                      title={t('llm.删除冒险')}
                      aria-label={t('llm.删除冒险 {{p0}}', { p0: item.title })}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </Popconfirm>
                </Row>
              ))}
            </ListStack>
          )}
        </PlinthCard>
      </Column>
      <NewAdventureDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={state.create}
      />
    </Wrap>
  );
}
