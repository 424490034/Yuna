import React, { useCallback } from 'react';
import { Prompts, Welcome } from '@ant-design/x';
import type { GetProp } from 'antd';
import {
  PlaceholderWrapper,
  PromptsWrapper,
} from '../../styles';
import LogoImg from '../../../../../assets/logo.png';

type PromptItem = {
  key: string;
  label: string;
  description: string;
};

type PromptGroup = {
  key: string;
  items: PromptItem[];
};

type MediaChatPlaceholderProps = {
  kindTitle: string;
  promptGroups: PromptGroup[];
  onPromptClick: (text: string) => void;
};

export const MediaChatPlaceholder: React.FC<MediaChatPlaceholderProps> = ({
  kindTitle,
  promptGroups,
  onPromptClick,
}) => {
  const handlePromptItemClick: GetProp<typeof Prompts, 'onItemClick'> =
    useCallback(
      (info) => {
        const raw = (info as unknown as { data?: unknown }).data;
        const description = (raw as { description?: unknown })?.description;
        if (typeof description !== 'string') return;
        onPromptClick(description);
      },
      [onPromptClick],
    );

  return (
    <PlaceholderWrapper>
      <Welcome
        style={{ width: '100%' }}
        variant="borderless"
        icon={<img src={LogoImg} alt="logo" width={60} height={60} />}
        title="欢迎使用 Yuna X"
        description={`开始你的${kindTitle}会话`}
      />
      <PromptsWrapper>
        {promptGroups.map((group) => (
          <Prompts
            key={group.key}
            items={[
              {
                key: group.key,
                label: '',
                children: group.items,
              },
            ]}
            styles={{
              list: { height: '100%' },
              item: {
                flex: 1,
                backgroundImage:
                  'linear-gradient(123deg, #e5f4ff 0%, #efe7ff 100%)',
                borderRadius: 12,
                border: 'none',
              },
              subItem: { padding: 0, background: 'transparent' },
            }}
            onItemClick={handlePromptItemClick}
            className="chat-prompt"
          />
        ))}
      </PromptsWrapper>
    </PlaceholderWrapper>
  );
};
