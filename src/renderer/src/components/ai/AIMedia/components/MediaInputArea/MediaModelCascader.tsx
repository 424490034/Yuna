import React, { useCallback, useMemo } from 'react';
import { Cascader } from 'antd';
import type { CascaderProps } from 'antd';
import type { DefaultOptionType } from 'antd/es/cascader';
import { useAIMediaModelContext } from '../../providers/aiModel';

type AIMediaKind = 'image' | 'video' | 'music';

type MediaModelCascaderProps = {
  kind: AIMediaKind;
  disabled: boolean;
};

type CascaderOnChange = NonNullable<
  CascaderProps<DefaultOptionType>['onChange']
>;
type CascaderOnChangeValue = Parameters<CascaderOnChange>[0];

export const MediaModelCascader: React.FC<MediaModelCascaderProps> = ({
  kind,
  disabled,
}) => {
  const { models, selectedModelId, setSelectedModelId } =
    useAIMediaModelContext();

  const unknownCategoryLabel = useMemo(() => '未分类', []);

  const resolvePathValues = useCallback(
    (values: CascaderOnChangeValue): Array<string | number> => {
      if (!Array.isArray(values) || values.length === 0) return [];
      const first = values[0];
      if (Array.isArray(first)) {
        const last = values[values.length - 1];
        return Array.isArray(last) ? last : [];
      }
      return values as Array<string | number>;
    },
    [],
  );

  const selected = useMemo(() => {
    return kind === 'image'
      ? selectedModelId.image
      : kind === 'video'
        ? selectedModelId.video
        : selectedModelId.music;
  }, [
    kind,
    selectedModelId.image,
    selectedModelId.music,
    selectedModelId.video,
  ]);

  const normalizeCategory = useCallback((value: string) => value.trim(), []);

  const modelItems = useMemo(() => {
    const list = models?.data ?? [];
    const ids = list.map((m) => m.id).filter(Boolean);

    if (selected && !ids.includes(selected)) {
      return [{ id: selected, supported_endpoint_types: [] }, ...list];
    }

    return list;
  }, [models?.data, selected]);

  const options = useMemo((): DefaultOptionType[] => {
    const map = new Map<string, Set<string>>();

    modelItems.forEach((m) => {
      const modelId = m.id;
      if (!modelId) return;

      const categories = (m.supported_endpoint_types ?? [])
        .map(normalizeCategory)
        .filter(Boolean);

      const finalCategories =
        categories.length > 0 ? categories : [unknownCategoryLabel];

      finalCategories.forEach((category) => {
        const set = map.get(category) ?? new Set<string>();
        set.add(modelId);
        map.set(category, set);
      });
    });

    const sortedCategories = Array.from(map.entries()).sort(([a], [b]) => {
      if (a === unknownCategoryLabel && b !== unknownCategoryLabel) return 1;
      if (b === unknownCategoryLabel && a !== unknownCategoryLabel) return -1;
      return a.localeCompare(b);
    });

    return sortedCategories.map(([category, set]) => {
      const children = Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((modelId) => ({
          label: modelId,
          value: modelId,
        }));

      return {
        label: category,
        value: category,
        children,
      };
    });
  }, [modelItems, normalizeCategory, unknownCategoryLabel]);

  const value = useMemo(() => {
    if (!selected) return undefined;
    const selectedItem = modelItems.find((m) => m.id === selected);
    const category =
      selectedItem?.supported_endpoint_types
        ?.map(normalizeCategory)
        .filter(Boolean)[0] || unknownCategoryLabel;
    return [category, selected];
  }, [modelItems, normalizeCategory, selected, unknownCategoryLabel]);

  const handleChange = useCallback(
    (values: CascaderOnChangeValue) => {
      const pathValues = resolvePathValues(values);
      const last = pathValues[pathValues.length - 1];
      if (typeof last !== 'string' || !last) return;
      setSelectedModelId(kind, last);
    },
    [kind, resolvePathValues, setSelectedModelId],
  );

  const popupContainer = useMemo(() => {
    return (trigger: HTMLElement) =>
      (trigger.parentElement || document.body) as HTMLElement;
  }, []);

  return (
    <Cascader
      value={value}
      options={options}
      onChange={handleChange}
      placeholder="选择模型"
      disabled={disabled}
      allowClear={false}
      showSearch
      style={{ width: 120 }}
      getPopupContainer={popupContainer}
    />
  );
};
