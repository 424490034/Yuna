// info 生成图片工具定义
// info 切换 assistant.settings.enableGenerateImage 的开关，门控 generate_image 内置工具

import { useEffect } from 'react';
import { GENERATE_IMAGE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';

// info 生成图片运行时上下文类型
type GenerateImageToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 生成图片运行时组件
// info TODO: 接入 usePreference / useAssistant 等 hooks 来读取绘画模型配置和助手设置
// info 当前为简化版本，避免依赖不存在的 hooks
const GenerateImageToolRuntime = ({ context }: { context: GenerateImageToolContext }) => {
  const { launcher } = context;

  // info TODO: 从 useAssistant 获取 assistant.settings.enableGenerateImage
  // info TODO: 从 usePreference('feature.paintings.default_model_id') 获取绘画模型 ID
  const enabled = false;
  const disabledReason = '未配置绘画模型';
  const isDisabled = true;

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...GENERATE_IMAGE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: '生成图片',
        description: '',
        searchAliases: getQuickPanelSearchAliases('生成图片', ['图片生成']),
        disabledReason,
        active: enabled,
        disabled: isDisabled,
        // info TODO: 实现 toggle 逻辑，调用 updateAssistant 切换 enableGenerateImage
        action: () => {
          // info TODO: 切换 assistant.settings.enableGenerateImage
        },
      },
    ]);
  }, [disabledReason, enabled, isDisabled, launcher]);

  return null;
};

// info 生成图片工具定义
const generateImageTool = defineTool({
  key: 'generate_image',
  label: GENERATE_IMAGE_TOOLBAR_MANIFEST.label,

  visibleInScopes: GENERATE_IMAGE_TOOLBAR_MANIFEST.visibleInScopes,

  composer: {
    runtime: ({ context }) => {
      return <GenerateImageToolRuntime context={context} />;
    },
  },
});

export default generateImageTool;