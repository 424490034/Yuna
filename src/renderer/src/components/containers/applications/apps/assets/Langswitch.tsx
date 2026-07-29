import React from 'react';
import i18next from 'i18next';

/** 语言切换组件 */
const LangSwitch = (): React.ReactElement<any> => {
  return (
    <div className="langSwitcher">
      <select
        value={i18next.language}
        onChange={(e) => i18next.changeLanguage(e.target.value)}
      >
        <option value="zh">中文</option>
      </select>
    </div>
  );
};

export default LangSwitch;
