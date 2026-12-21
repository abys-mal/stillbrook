import type { Language } from './profile';

const words = {
  categories: ['Settings categories', '设置分类', '設定分類'],
  appearance: ['Appearance', '外观', '外觀'],
  bible: ['Bible & Reading', '圣经与阅读', '聖經與閱讀'],
  memory: ['Scripture Memory', '经文背诵', '經文背誦'],
  audio: ['Audio & Playback', '音频与播放', '音訊與播放'],
  goals: ['Progress & Goals', '进度与目标', '進度與目標'],
  notifications: ['Notifications', '通知', '通知'],
  storage: ['Content & Data', '内容与数据', '內容與資料'],
  about: ['About', '关于', '關於'],
  appearanceHelp: ['Choose how Stillbrook looks and moves on this device.', '选择 Stillbrook 在此设备上的外观和动态效果。', '選擇 Stillbrook 在此裝置上的外觀和動態效果。'],
  bibleHelp: ['Choose your editions and adjust how Scripture appears in the reader.', '选择圣经译本，并调整阅读器中的经文显示。', '選擇聖經譯本，並調整閱讀器中的經文顯示。'],
  memoryHelp: ['Set how closely practice answers need to match the passage.', '设置练习答案需要与经文相符的程度。', '設定練習答案需要與經文相符的程度。'],
  audioHelp: ['Playback defaults take effect immediately and stay in sync with the player.', '播放偏好立即生效，并与播放器同步。', '播放偏好立即生效，並與播放器同步。'],
  goalsHelp: ['Set daily goals and choose how to protect your streak.', '设置每日目标，并选择如何保护连续记录。', '設定每日目標，並選擇如何保護連續紀錄。'],
  notificationsHelp: ['Choose which reminders Stillbrook can show on this device.', '选择 Stillbrook 可以在此设备上显示的提醒。', '選擇 Stillbrook 可以在此裝置上顯示的提醒。'],
  storageHelp: ['Manage offline content and keep a copy of your personal data.', '管理离线内容，并备份个人数据。', '管理離線內容，並備份個人資料。'],
  aboutHelp: ['Find the app version, Scripture sources, and credits.', '查看应用版本、经文来源和致谢。', '查看應用程式版本、經文來源和致謝。'],
  theme: ['Theme', '主题', '主題'],
  licenseName: [
    'Stillbrook Source-Available License v1.0', 'Stillbrook 源码可查阅许可 v1.0', 'Stillbrook 原始碼可查閱授權 v1.0',
  ],
  licenseUse: [
    'Free, source-available software for personal and noncommercial use. You may study the source, make private modifications for permitted purposes, and contribute to the official project.',
    'Stillbrook 是免费的源码可查阅软件，可用于个人和非商业用途。你可查看源码、在许可范围内进行私人修改，并向官方项目提交贡献。',
    'Stillbrook 是免費的原始碼可查閱軟體，可用於個人及非商業用途。你可查閱原始碼、在授權範圍內進行私人修改，並向官方專案提交貢獻。',
  ],
  licenseSharing: [
    'You may share complete, unmodified official packages for free if you keep the notices and follow third-party terms. Other redistribution and commercial exploitation require permission except where the license expressly allows them.',
    '在保留声明并遵守第三方条款的前提下，你可免费分享完整、未经修改的官方安装包。除许可明确允许的情形外，其他再分发及商业利用均需获得授权。',
    '在保留聲明並遵守第三方條款的前提下，你可免費分享完整、未經修改的官方安裝套件。除授權明確允許的情形外，其他再散布及商業利用均需獲得許可。',
  ],
  licenseCreations: [
    'You retain rights to your own creations and may share or sell finished artwork with authorized backgrounds where the underlying rights permit it. Scripture, recordings, scores, fonts, and software dependencies retain their own terms.',
    '你保有自己创作的权利。在相关内容权利允许时，你可分享或出售使用授权背景的成品。经文、录音、乐谱、字体和软件依赖项各自适用其独立条款。',
    '你保有自己創作的權利。在相關內容權利允許時，你可分享或出售使用授權背景的成品。經文、錄音、樂譜、字型和軟體相依套件各自適用其獨立條款。',
  ],
  readLicense: ['Read the full software license', '阅读完整软件许可', '閱讀完整軟體授權'],
  licenseLanguage: ['Official license text in English', '以下为英文正式许可文本', '以下為英文正式授權文本'],
  readNotices: ['Third-party software notices', '第三方软件声明', '第三方軟體聲明'],
  projectContact: ['Support and copyright inquiries', '支持与版权咨询', '支援與著作權諮詢'],
  contentLicenses: ['Content credits and licenses', '内容来源与许可', '內容來源與授權'],
  downloadNotices: ['Save the notices as text', '将声明保存为文本', '將聲明儲存為文字'],
  noticesLoading: ['Opening the notices…', '正在打开声明…', '正在開啟聲明…'],
  noticesFailed: ['The notices could not be opened. Close and reopen this section to retry.', '无法打开声明。请关闭并重新展开此部分以重试。', '無法開啟聲明。請關閉並重新展開此區塊以重試。'],
  motion: ['Animations', '动画', '動畫'],
  system: ['Follow system', '跟随系统', '跟隨系統'],
  enabled: ['Enabled', '启用', '啟用'],
  reduced: ['Reduced motion', '减少动态效果', '減少動態效果'],
  disabled: ['Disabled', '关闭', '關閉'],
  motionHelp: ['Reduced motion keeps brief feedback and removes movement between pages.', '减少动态效果会保留简短反馈，并取消页面切换时的移动。', '減少動態效果會保留簡短回饋，並取消頁面切換時的移動。'],
  storedAudio: ['Open Audio Bible downloads', '打开有声圣经下载', '開啟有聲聖經下載'],
  backupHelp: ['Export, restore, or move annotations, progress, and designs.', '导出、恢复或迁移批注、进度与设计。', '匯出、還原或移轉註記、進度與設計。'],
  contentHelp: ['Manage installed collections, reading plans, and replaceable content.', '管理已安装的合集、读经计划与可重新下载的内容。', '管理已安裝的合集、讀經計畫與可重新下載的內容。'],
} as const;

export function settingsCopy(language: Language) {
  const index = language === 'en' ? 0 : language === 'zh-Hans' ? 1 : 2;
  return Object.fromEntries(Object.entries(words).map(([key, text]) => [key, text[index]])) as Record<keyof typeof words, string>;
}

