/**
 * PetStageGroup — N 实例编排（遍历 instances[] 渲染 PetInstance，key=id）。
 *
 * 编排职责：实例视图组装（driver 快照 + 气泡文案路由）、play 按 petId 路由、
 * 舞台控制器注册表维护；动画策略（待机轮播/睡觉/工作）仍由上层动画编排 hook 驱动。
 */
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { AnimationName } from '../consts/animations';
import type { PetBubbleItem } from '../PetBubble';
import type { PetPlayOptions, PetStageController, PetStageProps } from '../PetStage';
import { PetInstance, type PetInstanceSnapshotView } from './PetInstance';

/** 编排句柄（上层调用入口：按 petId 播放动画） */
export type PetStageGroupHandle = {
  /** 按 petId 路由播放（未知 id 静默忽略） */
  play: (petId: string, name: AnimationName, options?: PetPlayOptions) => void;
  /** 注册实例 play 工厂（测试注入替身；返回 null 表示该实例暂不可播） */
  setPlayerFactory: (factory: (petId: string) => ((name: string, options?: PetPlayOptions) => void) | null) => void;
};

/** PetStageGroup 入参 */
export type PetStageGroupProps = {
  /** 实例视图列表（key=id） */
  instances: PetInstanceSnapshotView[];
  /** 每实例气泡文案映射（petId → 文案；缺文案不显示） */
  bubbleMessages?: Record<string, string>;
  /** 打字机覆盖文案（workOutput 全局单路；覆盖 petId 指定实例） */
  bubbleOverridePetId?: string;
  /** 打字机覆盖文案内容 */
  bubbleOverrideText?: string;
  /** 气泡方位映射（petId → 方位；缺省 top） */
  bubblePlacements?: Record<string, 'top' | 'bottom' | 'left' | 'right'>;
  /** 全局界面字号 */
  font: number;
  /** 气泡点击回调（携带实例 id 与队列项） */
  onBubbleClick?: (petId: string, item: PetBubbleItem) => void;
  /** 舞台控制器挂载回调（petId → 控制器；编排路由表注册） */
  onStageReady?: (petId: string, controller: PetStageController | null) => void;
  /** 悬停进入实例（带 petId 路由；快捷键门禁开启） */
  onPointerEnterAt?: (petId: string) => void;
  /** 悬停离开（共用门禁关闭） */
  onPointerLeave?: () => void;
  /** 指针按下实例（带 petId 路由；拖拽选中实例依据） */
  onPointerDownAt?: (petId: string) => void;
  /** 逐实例透传的舞台事件绑定（指针/单击/双击/右键菜单；与 PetStage Props 同构，size 由实例快照锁定） */
  stageBinders?: Partial<Omit<PetStageProps, 'size'>>;
  /** 角标插槽内容（如麦克风角标；渲染进指定实例本体盒内，随实例移动） */
  cornerSlot?: React.ReactNode;
  /** 角标插槽挂载实例 id（编排层传主实例 id；其余实例不渲染） */
  cornerSlotPetId?: string;
};

/** N 实例编排（play 路由表 + PetInstance 遍历） */
export const PetStageGroup = forwardRef<PetStageGroupHandle, PetStageGroupProps>(
  (props, ref) => {
    const {
      instances,
      bubbleMessages,
      bubbleOverridePetId,
      bubbleOverrideText,
      bubblePlacements,
      font,
      onBubbleClick,
      onStageReady,
      onPointerEnterAt,
      onPointerLeave,
      onPointerDownAt,
      stageBinders,
      cornerSlot,
      cornerSlotPetId,
    } = props;
    /** 指针/交互事件绑定（逐实例透传，全部实例共用同一组回调） */
    const binderProps = (stageBinders ?? {}) as Record<string, unknown>;

    /** 舞台控制器注册表（petId → 控制器） */
    const stageMapRef = useRef(new Map<string, PetStageController>());
    /** play 工厂引用（测试注入替身；生产恒 null） */
    const playerFactoryRef = useRef<
      ((petId: string) => ((name: string, options?: PetPlayOptions) => void) | null) | null
    >(null);

    /** 舞台控制器挂载/卸载（注册表 + 上层回调双路由） */
    const handleStageReady = useCallback(
      (id: string, controller: PetStageController | null) => {
        if (controller) {
          stageMapRef.current.set(id, controller);
        } else {
          stageMapRef.current.delete(id);
        }
        onStageReady?.(id, controller);
      },
      [onStageReady],
    );

    /** 悬停进入实例（带 petId 路由上层） */
    const handlePointerEnter = useCallback(
      (id: string) => {
        onPointerEnterAt?.(id);
      },
      [onPointerEnterAt],
    );

    /** 卸载清空注册表 */
    useEffect(() => {
      const map = stageMapRef.current;
      return () => {
        map.clear();
      };
    }, []);

    /** 按 petId 路由播放（未注册实例静默忽略；优先工厂替身，回退注册表真实控制器） */
    const play = useCallback((petId: string, name: AnimationName, options?: PetPlayOptions): void => {
      if (!stageMapRef.current.has(petId)) {
        return;
      }
      /** 工厂替身（测试注入） */
      const injected = playerFactoryRef.current?.(petId);
      if (injected) {
        injected(name, options);
        return;
      }
      stageMapRef.current.get(petId)?.play(name, options);
    }, []);

    /** 注册 play 工厂（测试注入入口） */
    const setPlayerFactory = useCallback(
      (factory: (petId: string) => ((name: string, options?: PetPlayOptions) => void) | null) => {
        playerFactoryRef.current = factory;
      },
      [],
    );

    useImperativeHandle(ref, () => ({ play, setPlayerFactory }), [play, setPlayerFactory]);

    return (
      <>
        {instances.map((instance) => (
          <PetInstance
            key={instance.id}
            instance={instance}
            onStageReady={handleStageReady}
            onPointerEnter={onPointerEnterAt ? () => handlePointerEnter(instance.id) : undefined}
            onPointerLeave={onPointerLeave}
            onPointerDownAt={onPointerDownAt}
            bubbleMessage={bubbleMessages?.[instance.id] ?? ''}
            bubbleOverride={
              bubbleOverridePetId === instance.id ? bubbleOverrideText : undefined
            }
            bubblePlacement={bubblePlacements?.[instance.id] ?? 'top'}
            font={font}
            cornerSlot={cornerSlotPetId === instance.id ? cornerSlot : undefined}
            onBubbleClick={
              onBubbleClick
                ? (item: PetBubbleItem) => onBubbleClick(instance.id, item)
                : undefined
            }
            {...(binderProps as Record<string, never>)}
          />
        ))}
      </>
    );
  },
);

PetStageGroup.displayName = 'PetStageGroup';
