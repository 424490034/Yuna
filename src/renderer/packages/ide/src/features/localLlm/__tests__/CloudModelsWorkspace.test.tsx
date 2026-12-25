/**
 * 云端模型选择页测试：可用模型可勾选，未启用模型禁用并展示原因。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CloudModelsWorkspace } from '../components/cloud/CloudModelsWorkspace';
import { localLlmApi } from '../apis/localLlmApi';

jest.mock('../apis/localLlmApi', () => ({
  localLlmApi: {
    cloudState: jest.fn(),
    cloudSetSelection: jest.fn(),
  },
}));

// 测试用云端页状态
const state = {
  rev: 0,
  providers: [
    {
      id: 'p1',
      name: '提供商一',
      paradigm: 'openai-compatible',
      models: [
        {
          key: 'ide-cloud/p1/e1',
          providerId: 'p1',
          entryId: 'e1',
          displayName: '模型甲',
          requestName: 'model-a',
          selected: false,
          available: true,
          reason: null,
        },
        {
          key: 'ide-cloud/p1/e2',
          providerId: 'p1',
          entryId: 'e2',
          displayName: '未启用模型',
          requestName: 'model-b',
          selected: false,
          available: false,
          reason: '未在 IDE 设置中启用这个模型。',
        },
      ],
    },
  ],
  enabledCount: 1,
  availableCount: 1,
  selectedCount: 0,
  refreshedAt: 1,
};

describe('CloudModelsWorkspace', () => {
  beforeEach(() => {
    (localLlmApi.cloudState as jest.Mock).mockResolvedValue(state);
    (localLlmApi.cloudSetSelection as jest.Mock).mockImplementation(async (selected: string[]) => ({
      ...state,
      selectedCount: selected.length,
      providers: state.providers.map((provider) => ({
        ...provider,
        models: provider.models.map((model) => ({
          ...model,
          selected: selected.includes(model.key),
        })),
      })),
    }));
  });

  it('展示可用与不可用模型，并保存勾选结果', async () => {
    render(<CloudModelsWorkspace />);

    expect(await screen.findByRole('heading', { name: '云端' })).toBeInTheDocument();
    const enabled = screen.getByRole('checkbox', { name: '选择云端模型 模型甲' });
    const disabled = screen.getByRole('checkbox', { name: '选择云端模型 未启用模型' });
    expect(enabled).toBeEnabled();
    expect(disabled).toBeDisabled();
    expect(screen.getByText('未在 IDE 设置中启用这个模型。')).toBeInTheDocument();

    fireEvent.click(enabled);
    await waitFor(() =>
      expect(localLlmApi.cloudSetSelection).toHaveBeenCalledWith(['ide-cloud/p1/e1']),
    );
    await waitFor(() => expect(enabled).toBeChecked());
  });
});
