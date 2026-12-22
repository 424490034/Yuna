/**
 * dshCuaCopyOverrides — 官方 cuaPermissions 语言包的宿主文案覆盖。
 *
 * 本仓将系统键鼠开关作为唯一授权门：开启后调用直接放行、不再弹每会话确认，
 * 官方 "每次会话仍需手动确认" 的说明与真实行为不符，故在语言包注册时替换
 * allowInputBody 文案；其余键与缺失语言保持官方原文。
 */

/** 各语言的「允许请求使用系统鼠标和键盘」说明文案（开启即免再次确认） */
const ALLOW_INPUT_BODY_OVERRIDES: Readonly<Record<string, string>> = {
  en: 'Let the agent request control of your mouse and keyboard during a session. When enabled, requests use the system mouse and keyboard directly without another confirmation.',
  zh: '允许智能体在会话中申请接管你的鼠标和键盘。开启后，调用时会直接使用系统鼠标和键盘，无需再次确认。',
  ja: 'セッション中にエージェントがマウスとキーボードの操作をリクエストできるようにします。有効にすると、追加の確認なしでシステムのマウスとキーボードを直接使用します。',
  es: 'Permite que el agente solicite el control de tu ratón y teclado durante una sesión. Cuando está activado, las solicitudes usan directamente el ratón y el teclado del sistema sin otra confirmación.',
  fr: 'Permet à l’agent de demander le contrôle de votre souris et de votre clavier pendant une session. Une fois activé, les demandes utilisent directement la souris et le clavier du système sans autre confirmation.',
  de: 'Erlaubt dem Agenten, während einer Sitzung die Steuerung von Maus und Tastatur anzufordern. Wenn aktiviert, nutzen Anfragen Systemmaus und Systemtastatur direkt ohne weitere Bestätigung.',
  ru: 'Позволяет агенту запрашивать управление вашей мышью и клавиатурой во время сеанса. Если включено, запросы напрямую используют системную мышь и клавиатуру без дополнительного подтверждения.',
  pt: 'Permite que o agente solicite o controle do seu mouse e teclado durante uma sessão. Quando ativado, as solicitações usam diretamente o mouse e o teclado do sistema sem outra confirmação.',
};

/**
 * 覆写官方 cuaPermissions 语言包中与实际行为不一致的说明文案。
 *
 * @param namespace 语言包命名空间
 * @param dicts 官方注册的语言字典（语言码 → 文案表）
 * @returns 覆写后的语言字典；无需覆写时原样返回入参
 */
export function applyDshCuaLocaleOverrides(
  namespace: string,
  dicts: Record<string, Record<string, string>>,
): Record<string, Record<string, string>> {
  if (namespace !== 'cuaPermissions' || !dicts || typeof dicts !== 'object') {
    return dicts;
  }
  /** 是否命中任一语言的说明文案 */
  let changed = false;
  /** 覆写后的语言字典副本（仅在命中时写入新对象） */
  const next: Record<string, Record<string, string>> = {};
  for (const [locale, dict] of Object.entries(dicts)) {
    const replacement = ALLOW_INPUT_BODY_OVERRIDES[locale];
    if (
      replacement !== undefined
      && dict
      && typeof dict === 'object'
      && typeof dict.allowInputBody === 'string'
      && dict.allowInputBody !== replacement
    ) {
      next[locale] = { ...dict, allowInputBody: replacement };
      changed = true;
    } else {
      next[locale] = dict;
    }
  }
  return changed ? next : dicts;
}
