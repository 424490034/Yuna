/**
 * ChatPanelChrome — 标签 / 残留提示 / 工具栏 / 人设卷帘 / 确认条（纯展示装配）。
 */
import React from 'react';
import type { ChatPanelConfirmKind, ChatPanelOrphan, ChatPanelPetView } from '../types';
import {
  ComposerSpacer,
  ConfirmBar,
  DangerButton,
  OrphanBar,
  PersonaBody,
  PersonaClip,
  PersonaRoll,
  Tab,
  TabsRow,
  ToolButton,
  Tools,
} from '../chatPanel.styles';

/** 组件入参 */
export interface ChatPanelChromeProps {
  /** 宠物视图 */
  petViews: ChatPanelPetView[];
  /** 当前实例 id */
  petId: string;
  /** 切换实例 */
  onPickPet: (id: string) => void;
  /** 残留实例明细 */
  orphans: ChatPanelOrphan[];
  /** 请求清理残留 */
  onClearOrphans: () => void;
  /** 多选模式 */
  selecting: boolean;
  /** 已勾选数量 */
  selectedCount: number;
  /** 切换多选 */
  onToggleSelecting: () => void;
  /** 请求删除选中 */
  onAskDelete: () => void;
  /** 请求清空 */
  onAskClearAll: () => void;
  /** 是否有记忆分界线 */
  hasMemoryLine: boolean;
  /** 记忆线定位 */
  onJumpMemory: () => void;
  /** 刷新历史 */
  onRefresh: () => void;
  /** 人设卷帘展开 */
  personaOpen: boolean;
  /** 切换人设卷帘 */
  onTogglePersona: () => void;
  /** 当前人设正文 */
  persona: string;
  /** 待确认操作 */
  pending: ChatPanelConfirmKind | null;
  /** 确认文案 */
  confirmText: string;
  /** 取消确认 */
  onCancelAsk: () => void;
  /** 确认执行 */
  onConfirmAsk: () => void;
}

/** 对话面板头部与工具栏 */
export const ChatPanelChrome: React.FC<ChatPanelChromeProps> = ({
  petViews,
  petId,
  onPickPet,
  orphans,
  onClearOrphans,
  selecting,
  selectedCount,
  onToggleSelecting,
  onAskDelete,
  onAskClearAll,
  hasMemoryLine,
  onJumpMemory,
  onRefresh,
  personaOpen,
  onTogglePersona,
  persona,
  pending,
  confirmText,
  onCancelAsk,
  onConfirmAsk,
}) => {
  /** 残留消息总数 */
  const orphanMessages = orphans.reduce((sum, item) => sum + item.messages, 0);

  return (
    <>
      <TabsRow>
        {petViews.map((pet) => (
          <Tab key={pet.id} type="button" $active={pet.id === petId} onClick={() => onPickPet(pet.id)}>
            {pet.label}
          </Tab>
        ))}
      </TabsRow>

      {orphans.length > 0 ? (
        <OrphanBar>
          <span>{`有 ${orphans.length} 只已删除宠物的历史（${orphanMessages} 条）`}</span>
          <ComposerSpacer />
          <ToolButton type="button" onClick={onClearOrphans}>
            清理
          </ToolButton>
        </OrphanBar>
      ) : null}

      <Tools>
        <ToolButton type="button" $pressed={personaOpen} onClick={onTogglePersona}>
          人设
        </ToolButton>
        <ToolButton type="button" $pressed={selecting} onClick={onToggleSelecting}>
          {selecting ? '取消选择' : '选择'}
        </ToolButton>
        {selecting ? (
          <ToolButton type="button" disabled={selectedCount === 0} onClick={onAskDelete}>
            {selectedCount === 0 ? '删除选中' : `删除选中 ${selectedCount}`}
          </ToolButton>
        ) : null}
        <ToolButton type="button" disabled={!hasMemoryLine} onClick={onJumpMemory}>
          记忆线
        </ToolButton>
        <ToolButton type="button" onClick={onRefresh}>
          刷新
        </ToolButton>
        <ToolButton type="button" onClick={onAskClearAll}>
          清空历史
        </ToolButton>
      </Tools>

      <PersonaRoll $open={personaOpen} aria-hidden={!personaOpen}>
        <PersonaClip>
          <PersonaBody>{persona}</PersonaBody>
        </PersonaClip>
      </PersonaRoll>

      {pending ? (
        <ConfirmBar role="alertdialog">
          <span>{confirmText}</span>
          <ComposerSpacer />
          <DangerButton type="button" onClick={onConfirmAsk}>
            删除
          </DangerButton>
          <ToolButton type="button" onClick={onCancelAsk}>
            取消
          </ToolButton>
        </ConfirmBar>
      ) : null}
    </>
  );
};
