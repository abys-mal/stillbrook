import { Converter } from 'opencc-js/cn2t';
import type { Language } from '../lib/profile';

let traditional: ReturnType<typeof Converter> | undefined;
export const assetTitle = (language: Language, en: string, zh: string) => language === 'en' ? en :
  language === 'zh-Hant' ? (traditional ??= Converter({ from: 'cn', to: 't' }))(zh) : zh;

