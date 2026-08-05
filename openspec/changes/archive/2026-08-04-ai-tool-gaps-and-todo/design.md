---
archived-with: 2026-08-04-ai-tool-gaps-and-todo
pulse_change: ai-tool-gaps-and-todo
role: technical-design
canonical_spec: openspec
---

## Context

褰撳墠 `ai/shared` 鐩綍涓嬬殑鍥惧儚鐢熸垚鍔熻兘瀛樺湪涓や釜鍏抽敭缂哄彛锛屽彟鏈?4 澶勫姛鑳藉崰浣?TODO 闇€瑕佸疄鐜般€傚弬鑰?`d:\code\cherry-studio` 鐨勫疄鐜板悗锛屽喅瀹氶噰鐢?**per-assistant 妯″紡**锛圕herry 椋庢牸锛夛紝浣?`enableGenerateImage` 鎴愪负姣忎釜鍔╂墜鐨勭嫭绔嬭缃€?
### 宸茬‘璁ょ殑缂哄彛

1. **鍚庣缂哄彛 鈥?PaintingTool 鏈敞鍐?*锛歚PaintingTool.ts` 宸插畾涔?`createGenerateImageToolEntry()` 涓斿寘鍚畬鏁寸殑鍙岄棬鎺ч€昏緫锛屼絾 `builtins/index.ts` 鐨?`registerBuiltinTools()` 涓湭璋冪敤 `reg.register(createGenerateImageToolEntry())`锛屽鑷村浘鍍忕敓鎴愬伐鍏峰湪 AI Runtime 涓笉鍙彂鐜般€傛澶栵紝褰撳墠鐨?`applies` 闂ㄦ帶妫€鏌?`scope.enableGenerateImage`锛堟墎骞冲瓧娈碉級锛屼絾璇ュ瓧娈靛湪杩愯鏃朵粠鏈璁剧疆锛屽鑷撮棬鎺у疄闄呬笂濮嬬粓涓嶉€氳繃銆傞渶鏀逛负 Cherry 椋庢牸鐨?`scope.assistant?.settings?.enableGenerateImage`銆?2. **鍓嶇缂哄彛 鈥?generateImageTool 纭紪鐮佺鐢?*锛歚generateImageTool.tsx` 鐨?`GenerateImageToolRuntime` 涓?`enabled = false`銆乣isDisabled = true`銆乣action: () => {}` 鍏ㄩ儴纭紪鐮侊紝涓?`useAssistant.ts` 鐨?`AssistantContext.settings` 缂哄皯 `enableGenerateImage` 瀛楁銆乣updateAssistantSettings` 涓虹┖鍑芥暟

### 鎵弿鍙戠幇鐨?TODO锛? 澶勶紝鍘婚噸鍚?5 涓嫭绔?TODO锛?
| TODO | 鏂囦欢 | 鎬ц川 | 鍙搷浣滄€?|
|------|------|------|---------|
| TODO(F23): 绉婚櫎 as 鏂█ | hooks/useExecutionOverlay.ts, transport/streamDispatchCoordinator.ts, transport/SSEChatTransport.ts | 渚濊禆 ai 鍖呮湭鏉ョ増鏈?| **闃诲** 鈥?闇€绛夊緟 F23 鐗堟湰鍙戝竷 |
| TODO: 瀹炵幇鍔╂墜鍒囨崲閫昏緫 | V2ChatContent/index.tsx L616 | 鍔熻兘鍗犱綅 | **鍙搷浣?* |
| TODO: 瀹炵幇 toggle 閫昏緫 | generateImageTool.tsx L37, L39 | 鍔熻兘鍗犱綅 | **鍙搷浣?*锛堝悓 Gap 2锛?|
| TODO: 涓?Provider 绯荤粺闆嗘垚 | ComposerToolRuntime.tsx L116 | 鍔熻兘鍗犱綅 | **鍙搷浣?* |

### 鍙傝€冨疄鐜?
- **Cherry Studio**: `generateImageTool.tsx` 鐨?`useGenerateImageToolController` 妯″紡 鈥?閫氳繃 `useAssistant(assistantId)` 璇诲彇 `assistant.settings.enableGenerateImage`锛岄€氳繃 `usePreference('feature.paintings.default_model_id')` 妫€鏌ョ粯鐢绘ā鍨嬮厤缃紝閫氳繃 `updateAssistant({ settings: { enableGenerateImage: !enabled } })` 鎸佷箙鍖?- **Cherry Studio**: `PaintingTool.ts` 鐨?`applies` 闂ㄦ帶 鈥?`scope.paintingModel && scope.assistant?.settings?.enableGenerateImage`
- **Cherry Studio**: `ComposerToolRuntimeHost` 鐨?`useProvider(model.providerId)` 鈥?鐪熷疄 provider 鏌ヨ娉ㄥ叆鍒?`ToolContext`
- **Cherry Studio**: `ChatComposer.handleAssistantChange` 鈥?閫氳繃 `updateTopic(topicId, { assistantId })` 鍒囨崲鍔╂墜

## Goals / Non-Goals

**Goals:**
- 淇 PaintingTool 鏈敞鍐屽埌 ToolRegistry 鐨勫悗绔己鍙?- 鍗囩骇 `PaintingTool.applies` 闂ㄦ帶涓?per-assistant 妯″紡锛坄scope.assistant?.settings?.enableGenerateImage`锛?- 鎵╁睍 `ToolApplyScope` 绫诲瀷锛屾坊鍔?`assistant` 瀛楁浠ユ敮鎸?per-assistant 闂ㄦ帶
- 瀹炵幇 generateImageTool 鍓嶇 toggle 鐨勭湡瀹為€昏緫锛堣繛鎺?useAssistant 鍜?usePreference锛?- 淇 useAssistant 閫傞厤鍣細娣诲姞 `enableGenerateImage` 瀛楁銆佸疄鐜?`updateAssistantSettings`銆佹坊鍔?`updateAssistant` 瀹屾暣 DTO 鏂规硶
- 瀹炵幇 V2ChatContent 涓?`handleDraftAssistantChange` 鐨勫姪鎵嬪垏鎹㈤€昏緫
- 瀹炵幇 ComposerToolRuntime 涓?`useProvider` 涓庡悗绔?Provider 绯荤粺鐨勯泦鎴?- 楠岃瘉鎵€鏈夊彉鏇翠笌鐜版湁涓氬姟娴佺▼鐨勫畬鏁撮泦鎴?
**Non-Goals:**
- 涓嶄慨鏀?`ai` 鍖呯殑 F23 绫诲瀷浣撶郴缁熶竴 TODO锛堜緷璧栧閮ㄧ増鏈彂甯冿紝褰撳墠涓嶅彲鎿嶄綔锛?- 涓嶆秹鍙?painting 寮曟搸鏈韩锛? 绉嶅紩鎿庡凡鍦ㄥ悗绔甯歌繍琛岋級
- 涓嶆秹鍙婂墠绔浘鐗囧睍绀?娓叉煋缁勪欢
- 涓嶆秹鍙婃潈闄愭ā寮忔垨 MCP 绛夊叾浠栧伐鍏?
## Decisions

### Decision 1: PaintingTool 娉ㄥ唽鏂瑰紡

**閫夋嫨**锛氬湪 `registerBuiltinTools()` 鏈熬娣诲姞 `reg.register(createGenerateImageToolEntry())`

**鐞嗙敱**锛?- 鍏朵粬鎵€鏈夊唴缃伐鍏峰潎閫氳繃姝ゆā寮忔敞鍐岋紙WebSearchTool銆並nowledgeListTool 绛夛級
- `createGenerateImageToolEntry()` 杩斿洖鐨?`ToolEntry` 宸插寘鍚?`applies` 鍙岄棬鎺ч€昏緫
- 鏀剧疆鍦ㄦ湯灏句繚鎸佷笌鐜版湁娉ㄥ唽椤哄簭涓€鑷达紝涓嶅奖鍝嶅叾浠栧伐鍏?
**褰卞搷鏂囦欢**锛歚src/main/utils/aiRuntime/core/tools/builtins/index.ts`

### Decision 2: PaintingTool.applies 闂ㄦ帶閲囩敤鍏ㄥ眬妯″紡锛堟墎骞冲瓧娈?+ assistant 鍏滃簳锛?
**閫夋嫨**锛氬皢 `applies` 闂ㄦ帶鏀瑰洖 `scope.enableGenerateImage`锛堟墎骞冲瓧娈碉級涓轰富锛屼繚鐣?`scope.assistant?.settings?.enableGenerateImage` 浣滀负鍏煎鍏滃簳

**鐞嗙敱**锛?- **鏋舵瀯绾︽潫淇**锛氬師璁捐鍙傝€?Cherry Studio 閫夋嫨 per-assistant 妯″紡锛屼絾鏈」鐩?`AiRuntimeCore` 鏄€氱敤杩愯鏃讹紙`AiRuntimeStreamParams` 鏃?assistant 姒傚康锛夛紝`ToolApplyScope` 鍦ㄨ繍琛屾椂鍙敱 `AiRuntimeCore.buildToolScope()` 鏋勫缓锛屾棤娉曡幏寰?per-agent 鏁版嵁
- **鏁版嵁妯″瀷瀵归綈**锛氭湰椤圭洰閰嶇疆灞傛槸鍏ㄥ眬 `AIControl`锛坋lectron-store 鍗曚緥锛夛紝`AIControlEdit` 鏃?agent 缁村害锛沗enableGenerateImage` 浣滀负鍏ㄥ眬寮€鍏充笌鐜版湁 `imageModelId` 閰嶇疆妯″紡涓€鑷?- **杩愯鏃堕獙璇?*锛歚streamChat`/`generate` 涓?`createToolAdapter` 鐨?scope 鍙傛暟鍘熷厛浼?`undefined`锛坄activeScope = { featureType: 'system' }`锛夛紝瀵艰嚧闂ㄦ帶鎭?false锛涚幇鐢?`buildToolScope()` 娉ㄥ叆 `paintingModel` + `enableGenerateImage`

**瀹炵幇缁嗚妭**锛?```typescript
// 鏈€缁堝疄鐜帮紙鍏ㄥ眬妯″紡 + assistant 鍏滃簳锛?applies: (scope) =>
  Boolean(scope.paintingModel) &&
  (Boolean(scope.enableGenerateImage) ||
    Boolean(scope.assistant?.settings?.enableGenerateImage)),
```

### Decision 3: ToolApplyScope 绫诲瀷鎵╁睍

**閫夋嫨**锛氬湪 `ToolApplyScope` 鎺ュ彛涓坊鍔?`assistant` 瀛楁锛堝吋瀹瑰厹搴曪級锛屼富瑕侀棬鎺ц蛋鎵佸钩 `enableGenerateImage`

**鐞嗙敱**锛?- 杩愯鏃?scope 鐢?`AiRuntimeCore.buildToolScope()` 鏋勫缓锛屾敞鍏ユ墎骞?`paintingModel` + `enableGenerateImage`
- 淇濈暀 `assistant.settings.enableGenerateImage` 渚涙湭鏉?per-agent 鍦烘櫙锛堝 Edge/OpenClaw agent 鐩存帴鏋勫缓 scope锛変娇鐢?- 鎵佸钩 `enableGenerateImage` 瀛楁浠?deprecated 鎭㈠涓鸿繍琛屾椂鐪熷疄娉ㄥ叆鐨勪富璺緞

**瀹炵幇缁嗚妭**锛?```typescript
// src/main/utils/aiRuntime/core/tools/types.ts
export interface ToolApplyScope {
  featureType: string;
  providerId?: string;
  modelId?: string;
  enabledToolIds?: ReadonlySet<string>;
  paintingModel?: string;
  // 鍏ㄥ眬妯″紡涓婚棬鎺э紙鐢?AiRuntimeCore.buildToolScope 娉ㄥ叆锛?  enableGenerateImage?: boolean;
  // 鍏煎鍏滃簳锛歱er-agent 鍦烘櫙鍙敞鍏?assistant settings
  assistant?: {
    settings?: {
      enableGenerateImage?: boolean;
    };
  };
  hasFileAttachments?: boolean;
}
```

### Decision 4: generateImageTool toggle 瀹炵幇妯″紡锛堝叏灞€妯″紡锛?
**閫夋嫨**锛氶€氳繃 `usePreference` 璇诲啓鍏ㄥ眬 `AIControl.enableGenerateImage`锛屾浛浠ｇ‖缂栫爜 assistant 鏁版嵁

**鐞嗙敱**锛?- `useAssistant` 杩斿洖鐨?assistant 鏄‖缂栫爜瀵硅薄锛坄settings.enableGenerateImage` 鎭?false锛夛紝鏃犳硶鍙嶆槧鍚庣鐪熷疄鐘舵€?- `usePreference` 鐩存帴璋冪敤 `AIControlQuery`/`AIControlEdit`锛屼笌鍚庣鍏ㄥ眬閰嶇疆妯″瀷涓€鑷达紙鍓嶇 toggle 鍗冲啓鍗宠锛?- 鍚屾椂璇诲彇 `imageModelId` 鍒ゆ柇"鏈厤缃粯鐢绘ā鍨?绂佺敤鎬侊紝涓庡悗绔?`resolveConfiguredPaintingModel()` 鍚屾簮

**瀹炵幇缁嗚妭**锛堝叏灞€妯″紡锛夛細
```typescript
const useGenerateImageToolController = ({ launcher }) => {
  const [imageModelId] = usePreference<string>('imageModelId');
  const [enableGenerateImage, setEnableGenerateImage] =
    usePreference<boolean>('enableGenerateImage');

  const enabled = enableGenerateImage ?? false;
  const disabledReason = imageModelId ? undefined : '鏈厤缃粯鐢绘ā鍨?;
  const isDisabled = Boolean(disabledReason);

  const handleToggle = useCallback(() => {
    if (isDisabled) return;
    setEnableGenerateImage(!enabled);
  }, [enabled, isDisabled, setEnableGenerateImage]);

  useEffect(() => {
    return launcher.registerLaunchers([{ ... }]);
  }, [disabledReason, enabled, handleToggle, isDisabled, launcher]);
};
```

### Decision 5: useAssistant 閫傞厤鍣ㄥ寮猴紙淇濈暀缁撴瀯锛宔nableGenerateImage 鐢?usePreference 鎵胯浇锛?
**閫夋嫨**锛歚AssistantContext.settings` 淇濈暀 `enableGenerateImage: boolean` 瀛楁锛堟帴鍙ｅ吋瀹癸級锛屼絾 toggle 璇诲啓鏀圭敱 `usePreference` 鍏ㄥ眬妯″紡瀹屾垚

**鐞嗙敱**锛?- `useAssistant` 鐨?assistant 鏁版嵁鏉ヨ嚜 chatStore/纭紪鐮侊紝鏃犳硶鍙嶆槧鍚庣 AIControl 鐪熷疄鐘舵€?- generateImageTool 涓嶅啀渚濊禆 `useAssistant`锛岄伩鍏?UI 鐘舵€佷笌鍚庣鑴辫妭
- `updateAssistantSettings`/`updateAssistant` 淇濈暀锛圕hatComposer 浠嶇敤浜?`reasoning_effort` 绛夊瓧娈电殑鎵佸钩鍐欏叆锛?
**瀹炵幇缁嗚妭**锛?1. `AssistantContext.settings` 淇濈暀 `enableGenerateImage: boolean` 瀛楁锛堥粯璁?false锛?2. `updateAssistantSettings`锛氳皟鐢ㄥ悗绔?`AIControlEdit` 璺敱鎸佷箙鍖栵紙鎵佸钩瀛楁鍐欏叆锛?3. toggle 鐘舵€佽鍐欙細`usePreference('enableGenerateImage')` / `usePreference('imageModelId')`锛堝叏灞€妯″紡锛?
### Decision 6: V2ChatContent handleDraftAssistantChange

**閫夋嫨**锛氬弬鑰?Cherry Studio 鐨?`ChatComposer.handleAssistantChange` 瀹炵幇锛岄€氳繃鏇存柊 topic 鐨?`assistantId` 鍒囨崲鍔╂墜

**鐞嗙敱**锛?- Cherry Studio 浣跨敤 `updateTopic(topicId, { assistantId: nextId })` 妯″紡
- 褰撳墠 `handleDraftAssistantChange` 涓虹┖鍑芥暟锛岄渶瑕佹帴鍏ュ疄闄呭垏鎹㈤€昏緫
- 浣跨敤 `useTopicMutations` 鎴栫瓑鏁堢殑 adapter 鏂规硶鎸佷箙鍖?
### Decision 7: ComposerToolRuntime useProvider 闆嗘垚

**閫夋嫨**锛氬弬鑰?Cherry Studio 鐨?`ComposerToolRuntimeHost`锛屼娇鐢?`useProviders` adapter hook 鏇挎崲鍗犱綅瀹炵幇

**鐞嗙敱**锛?- Cherry Studio 閫氳繃 `useProvider(model.providerId)` 鑾峰彇鐪熷疄 provider 骞舵敞鍏?`ToolContext`
- 褰撳墠鍗犱綅 `useProvider` 濮嬬粓杩斿洖 `{ provider: undefined }`
- 闆嗘垚鍚?`provider` 鍙€氳繃 `ToolRenderContext` 浼犻€掔粰宸ュ叿鐨勬潯浠跺洖璋?
## Implementation Plan

### Wave 1: 淇涓や釜鍔熻兘缂哄彛锛堥珮浼樺厛绾э級

**Task 1.1: 娉ㄥ唽 PaintingTool 鍒?ToolRegistry**
- 鏂囦欢锛歚src/main/utils/aiRuntime/core/tools/builtins/index.ts`
- 鏀瑰姩锛氭坊鍔?`import { createGenerateImageToolEntry } from './PaintingTool'` 鍜?`reg.register(createGenerateImageToolEntry())`
- 楠岃瘉锛歚pnpm typecheck` 閫氳繃

**Task 1.2: 鎵╁睍 ToolApplyScope 绫诲瀷**
- 鏂囦欢锛歚src/main/utils/aiRuntime/core/tools/types.ts`
- 鏀瑰姩锛氭坊鍔?`assistant?: { settings?: { enableGenerateImage?: boolean } }` 瀛楁
- 楠岃瘉锛歚pnpm typecheck` 閫氳繃

**Task 1.3: 鍗囩骇 PaintingTool.applies 闂ㄦ帶**
- 鏂囦欢锛歚src/main/utils/aiRuntime/core/tools/builtins/PaintingTool.ts`
- 鏀瑰姩锛氬皢 `scope.enableGenerateImage` 鏀逛负 `scope.assistant?.settings?.enableGenerateImage`
- 楠岃瘉锛歚pnpm typecheck` 閫氳繃

**Task 1.4: 淇 useAssistant 閫傞厤鍣?*
- 鏂囦欢锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/useAssistant.ts`
- 鏀瑰姩锛?  - 娣诲姞 `enableGenerateImage: boolean` 鍒?`AssistantContext.settings`
  - 瀹炵幇 `updateAssistantSettings` 璋冪敤鍚庣閰嶇疆璺敱
  - 娣诲姞 `updateAssistant` 鏂规硶锛堝畬鏁?DTO锛?- 楠岃瘉锛歚pnpm lint` 閫氳繃

**Task 1.5: 瀹炵幇 generateImageTool toggle 閫昏緫**
- 鏂囦欢锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/generateImageTool.tsx`
- 鏀瑰姩锛氶€氳繃 `usePreference('enableGenerateImage')` / `usePreference('imageModelId')` 鍏ㄥ眬璇诲啓锛堟浛浠?useAssistant 纭紪鐮侊級
- 楠岃瘉锛歚pnpm typecheck` + `pnpm lint` 閫氳繃

**Task 1.6: 淇 usePreference 璇锋眰鏂规硶**
- 鏂囦欢锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/usePreference.ts`
- 鏀瑰姩锛歚AIControlQuery` 鐨?`method` 浠?`'get'` 鏀逛负 `'post'`锛坣odeServer 榛樿浠?POST锛?- 楠岃瘉锛歚pnpm lint` 閫氳繃

### Wave 2: 瀹炵幇 TODO 鍔熻兘锛堜腑浼樺厛绾э級

**Task 2.1: 瀹炵幇 V2ChatContent 鍔╂墜鍒囨崲閫昏緫**
- 鏂囦欢锛歚src/renderer/src/components/ai/shared/V2ChatContent/index.tsx`
- 鏀瑰姩锛氬湪 `handleDraftAssistantChange` 涓疄鐜?topic/chat 鐨?assistantId 鏇存柊
- 楠岃瘉锛歚pnpm typecheck` + `pnpm lint` 閫氳繃

**Task 2.2: 瀹炵幇 ComposerToolRuntime Provider 闆嗘垚**
- 鏂囦欢锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/ComposerToolRuntime.tsx`
- 鏀瑰姩锛氫娇鐢?`useProviders` 鏇挎崲鍗犱綅 `useProvider` 瀹炵幇锛屾敞鍏?`provider` 鍒?`ToolRenderContext`
- 楠岃瘉锛歚pnpm typecheck` + `pnpm lint` 閫氳繃

### Wave 3: 鍚庣 scope 娉ㄥ叆锛堜慨澶嶈繍琛屾椂闂ㄦ帶鎭?false锛?
**Task 3.1: AiRuntimeCore 鏋勫缓鐪熷疄 ToolScope**
- 鏂囦欢锛歚src/main/utils/aiRuntime/core/AiRuntimeCore.ts`銆乣src/main/utils/nodeServer/types/ai/controlType.ts`
- 鏀瑰姩锛氭柊澧?`buildToolScope()` 娉ㄥ叆 `paintingModel`锛圓IControl.imageModelId锛? `enableGenerateImage`锛沗AIControl` 绫诲瀷鍔?`enableGenerateImage?: boolean`锛沗streamChat`/`generate` 浼犲叆鐪熷疄 scope
- 楠岃瘉锛歫est锛圥aintingTool + aiRuntime tools 鍏ㄩ噺锛?
### Wave 4: 闆嗘垚楠岃瘉

**Task 4.1: 闆嗘垚楠岃瘉**
- 妫€鏌?generateImageTool 鍦?Inputbar 宸ュ叿鏍忎腑鐨勭姸鎬佽仈鍔紙鍏ㄥ眬 toggle 璇诲啓锛?- 妫€鏌ュ浘鐗囩敓鎴愯姹備粠鍓嶇鍒板悗绔殑瀹屾暣閾捐矾锛坱oggle 鈫?AIControlEdit 鈫?buildToolScope 鈫?PaintingTool.applies 鈫?generateImageFromPrompt锛?- 杩愯 `pnpm lint`锛堟寚瀹氭枃浠讹級銆乯est锛坅iRuntime tools锛夐€氳繃
- 妫€鏌ユ棤瀛ゅ効鍔熻兘锛堟湭浣跨敤鐨勫鍑?缁勪欢锛?
## Risks / Trade-offs

| 椋庨櫓 | 缂撹В鎺柦 |
|------|---------|
| `enableGenerateImage` 鏈厤缃椂闂ㄦ帶鍥為€€涓?false锛坒ail-closed锛?| 璁捐濡傛 鈥?鏈厤缃?鏈惎鐢ㄦ椂涓嶅簲鎻愪緵鍥惧儚鐢熸垚 |
| `buildToolScope()` 璺ㄦā鍧楀紩鐢?`AIControlModel`锛坣odeServer store锛?| 涓?`painting.ts` 鐜版湁寮曠敤涓€鑷达紱`AIControlModel` 涓鸿繘绋嬬骇鍗曚緥锛岃繍琛屾椂宸插垵濮嬪寲 |
| `usePreference` 鏌ヨ涓哄紓姝ワ紝toggle 鍒濆鍊肩煭鏆備负 undefined | 榛樿 `false`锛坒ail-closed锛夛紝鍔犺浇瀹屾垚鍚庡嵆鏃跺弽鏄犲悗绔姸鎬?|
| `handleDraftAssistantChange` 鍒囨崲鍔╂墜娑夊強浼氳瘽 key 瑙ｆ瀽 | 浣跨敤 `switchSession` + `buildSessionSwitchPatch`锛屼笌 Sidebar 鍒囨崲閫昏緫涓€鑷?|
| PaintingTool 鐨?`applies` 娴嬭瘯闇€瑕佹洿鏂?| 宸叉洿鏂?`PaintingTool.test.ts` 瑕嗙洊鎵佸钩 + assistant 鍏滃簳涓ょ妯″紡 |
| F23 绫诲瀷浣撶郴缁熶竴 TODO 鏃犳硶鍦ㄦ湰鍙樻洿涓В鍐?| 鏄庣‘鏍囪涓?Non-Goals锛屽湪 `useExecutionOverlay.ts` 绛夋枃浠朵腑淇濈暀 as 鏂█ |

## Open Questions锛堝凡瑙ｅ喅锛?
1. ~~`useAssistant` 鐨?`updateAssistantSettings` 搴旇鐩存帴璋冪敤 `AIControlEdit` 璺敱锛岃繕鏄€氳繃 store 涓浆锛焴~ 鈫?宸茶В鍐筹細鐩存帴璋冪敤 `AIControlEdit`锛堝叏灞€妯″紡锛屼笌 `usePreference` 涓€鑷达級锛泃oggle 璇诲啓鏀圭敱 `usePreference` 瀹屾垚
2. ~~`handleDraftAssistantChange` 鍒囨崲鍔╂墜鏃舵槸鍚﹂渶瑕佹洿鏂?`currentSessionKey`锛焴~ 鈫?宸茶В鍐筹細閫氳繃 `switchSession` + `buildSessionSwitchPatch` 鏇存柊浼氳瘽 key 骞惰Е鍙?loadHistory