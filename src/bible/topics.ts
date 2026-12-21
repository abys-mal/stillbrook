import type { Language } from '../lib/profile';

interface Topic { title: Record<Language, string>; terms: string[]; passages: string[] }
export const topics: Topic[] = [
  { title: { en: 'Faith', 'zh-Hans': '信心', 'zh-Hant': '信心' }, terms: ['trust', 'belief', '信靠', '相信'],
    passages: ['HEB.11.1', 'HEB.11.6', 'ROM.10.17', 'EPH.2.8', 'MRK.9.24'] },
  { title: { en: 'Salvation', 'zh-Hans': '救恩', 'zh-Hant': '救恩' }, terms: ['gospel', 'saved', '福音', '得救'],
    passages: ['JHN.3.16', 'ROM.10.9', 'ACT.4.12', 'EPH.2.8', 'TIT.3.5'] },
  { title: { en: 'Prayer', 'zh-Hans': '祷告', 'zh-Hant': '禱告' }, terms: ['pray', 'intercession', '祈祷', '祈禱', '代求'],
    passages: ['MAT.6.9', 'PHP.4.6', '1TH.5.17', 'JAS.5.16', '1JN.5.14'] },
  { title: { en: 'Forgiveness', 'zh-Hans': '饶恕', 'zh-Hant': '饒恕' }, terms: ['forgive', 'mercy', '宽恕', '寬恕', '赦免'],
    passages: ['EPH.4.32', 'COL.3.13', '1JN.1.9', 'MAT.6.14', 'PSA.103.12'] },
  { title: { en: 'Anxiety', 'zh-Hans': '忧虑', 'zh-Hant': '憂慮' }, terms: ['fear', 'worry', '焦虑', '焦慮', '担心', '擔心'],
    passages: ['PHP.4.6', 'PHP.4.7', '1PE.5.7', 'MAT.6.34', 'PSA.56.3'] },
  { title: { en: 'Healing', 'zh-Hans': '医治', 'zh-Hant': '醫治' }, terms: ['heal', 'restoration', '痊愈', '痊癒', '恢复', '恢復'],
    passages: ['PSA.147.3', 'JAS.5.14', 'JAS.5.15', 'MRK.5.34', 'JER.17.14'] },
  { title: { en: 'Hope', 'zh-Hans': '盼望', 'zh-Hant': '盼望' }, terms: ['expectation', 'encouragement', '希望', '鼓励', '鼓勵'],
    passages: ['ROM.15.13', 'ROM.5.5', 'HEB.6.19', '1PE.1.3', 'PSA.42.11'] },
  { title: { en: 'Suffering', 'zh-Hans': '苦难', 'zh-Hant': '苦難' }, terms: ['grief', 'trial', 'affliction', '患难', '患難', '试炼', '試煉'],
    passages: ['ROM.8.18', '2CO.1.4', '2CO.4.17', 'JAS.1.2', '1PE.4.12'] },
  { title: { en: 'Love', 'zh-Hans': '爱', 'zh-Hant': '愛' }, terms: ['charity', 'compassion', '慈爱', '慈愛', '关爱', '關愛'],
    passages: ['JHN.13.34', '1CO.13.4', '1JN.4.8', '1JN.4.19', 'MAT.22.37'] },
  { title: { en: 'Spiritual growth', 'zh-Hans': '属灵成长', 'zh-Hant': '屬靈成長' }, terms: ['discipleship', 'maturity', '门徒', '門徒', '长进', '長進'],
    passages: ['2PE.3.18', 'COL.1.10', 'EPH.4.15', 'GAL.5.22', 'JHN.15.5'] },
];
