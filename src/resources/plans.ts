import { books, maxVerse, type Ref } from '../bible/reference';
import { splitReading, toPassage, type Localized, type PlanDefinition } from './model';

const all = books.flatMap((book) => book.chapters.map((_, index): Ref => ({ book: book.id, chapter: index + 1, verse: 1 })));
const chapters = (...ids: string[]) => ids.flatMap((id) => all.filter((ref) => ref.book === id));
const gospels = ['MAT', 'MRK', 'LUK', 'JHN'];
const order = ('GEN JOB EXO LEV NUM DEU JOS JDG RUT 1SA 2SA PSA 1CH 1KI PRO ECC SNG 2KI 2CH JON AMO HOS MIC ISA ' +
  'NAM ZEP HAB JER LAM OBA EZK DAN EZR HAG ZEC EST NEH MAL JOL MAT MRK LUK JHN ACT JAS GAL 1TH 2TH ' +
  '1CO 2CO ROM EPH PHP COL PHM 1TI TIT 1PE HEB 2TI 2PE JUD 1JN 2JN 3JN REV').split(' ');

function paced(id: string, title: Localized, description: Localized, refs: Ref[], length: number, balanced = false): PlanDefinition {
  return { id, title, description, days: splitReading(refs, length, balanced ? refs.map((ref) => maxVerse(ref.book, ref.chapter)) : undefined), reward: true };
}
function themed(id: string, title: Localized, description: Localized, references: string[]): PlanDefinition {
  return { id, title, description, days: references.map((day) => day.split(';').map(toPassage)), reward: true };
}

export const plans: PlanDefinition[] = [
  paced('bible-year', ['Bible in a Year','一年读完圣经','一年讀完聖經'], ['The complete Bible in canonical order, paced by chapter length.','按正典顺序与章节长度安排全本圣经。','按正典順序與章節長度安排全本聖經。'], all, 365, true),
  paced('nt-90', ['New Testament in 90 Days','九十天读新约','九十天讀新約'], ['From the Gospels to Revelation in three months.','三个月内从福音书读到启示录。','三個月內從福音書讀到啟示錄。'], all.slice(all.findIndex((ref) => ref.book === 'MAT')), 90, true),
  paced('psalms-30', ['Psalms in 30 Days','三十天读诗篇','三十天讀詩篇'], ['Five psalms a day, with room for praise and lament.','每日五篇，默想赞美与哀歌。','每日五篇，默想讚美與哀歌。'], chapters('PSA'), 30),
  paced('proverbs-31', ['Proverbs in 31 Days','三十一天读箴言','三十一天讀箴言'], ['One chapter a day for practical wisdom.','每日一章，体会日常生活的智慧。','每日一章，體會日常生活的智慧。'], chapters('PRO'), 31),
  paced('gospels-40', ['Four Gospels in 40 Days','四十天读四福音','四十天讀四福音'], ['Read each account of Jesus from beginning to end.','从头到尾读完四卷福音书。','從頭到尾讀完四卷福音書。'], chapters(...gospels), 40, true),
  themed('life-of-jesus', ['The Life of Jesus','耶稣的生平','耶穌的生平'], ['Follow Jesus from his birth through the resurrection and ascension.','从降生读到复活与升天。','從降生讀到復活與升天。'], ['Luk 1:26-38','Luk 2:1-20','Mat 3:13-17','Mat 4:1-11','Mrk 1:14-20','Mat 5:1-16','Mrk 4:35-41','Luk 10:25-37','Jhn 11:17-44','Luk 19:28-44','Jhn 13:1-17','Mrk 15:16-39','Jhn 20:1-18','Act 1:1-11']),
  themed('foundations', ['Foundations of Christian Faith','基督信仰根基','基督信仰根基'], ['Creation, grace, discipleship, and the hope of resurrection.','默想创造、恩典、门徒生活与复活盼望。','默想創造、恩典、門徒生活與復活盼望。'], ['Gen 1:1-31','Gen 3:1-24','Exo 20:1-17','Isa 53:1-12','Jhn 1:1-18','Jhn 3:1-21','Rom 5:1-21','Rom 8:1-17','Eph 2:1-22','Mat 22:34-40','Act 2:37-47','Gal 5:13-26','1Co 15:1-28','Rev 21:1-8']),
  paced('chronological-year', ['Chronological Bible Survey','圣经年代概读','聖經年代概讀'], ['The whole Bible in an approximate historical order by book.','按书卷的大致历史时序读完整本圣经。','按書卷的大致歷史時序讀完整本聖經。'], chapters(...order), 365, true),
  paced('acts-28', ['Acts in 28 Days','二十八天读使徒行传','二十八天讀使徒行傳'], ['Trace the growth of the early church, one chapter a day.','每天一章，追溯初代教会的成长。','每天一章，追溯初代教會的成長。'], chapters('ACT'), 28),
  themed('learning-to-pray', ['Learning to Pray','学习祷告','學習禱告'], ['Prayers of praise, confession, lament, and trust.','阅读赞美、认罪、哀告和信靠的祷告。','閱讀讚美、認罪、哀告和信靠的禱告。'], ['Psa 63:1-11','Psa 51:1-19','Psa 13:1-6','1Sa 2:1-10','1Ki 8:22-30','Neh 1:4-11','Dan 9:1-19','Mat 6:5-15','Luk 11:1-13','Luk 18:1-14','Jhn 17:1-26','Act 4:23-31','Eph 3:14-21','Php 4:4-9']),
  paced('jonah-four', ['Jonah in Four Days','四天读约拿书','四天讀約拿書'], ['Follow Jonah from his flight to the question that closes the book.','从约拿逃避呼召读到书卷结尾的问题。','從約拿逃避呼召讀到書卷結尾的問題。'], chapters('JON'), 4),
  themed('philippians-seven', ['Philippians in Seven Days','七天读腓立比书','七天讀腓立比書'], ['Read Paul’s whole letter in seven passages on humility, perseverance, and joy.','分七段读完保罗的书信，一同思想谦卑、坚忍和喜乐。','分七段讀完保羅的書信，一同思想謙卑、堅忍和喜樂。'], ['Php 1:1-11','Php 1:12-30','Php 2:1-11','Php 2:12-30','Php 3:1-21','Php 4:1-9','Php 4:10-23']),
  themed('hope-in-hardship', ['Hope in Hardship','艰难中的盼望','艱難中的盼望'], ['Read biblical prayers and promises for seasons of hardship.','艰难时阅读经文中的祷告与应许。','艱難時閱讀經文中的禱告與應許。'], ['Psa 42:1-11','Psa 46:1-11','Isa 40:27-31','Lam 3:19-33','Jhn 14:1-14','Rom 8:18-39','2Co 4:7-18','1Pe 1:3-9','Heb 6:13-20','Rev 21:1-7']),
];
