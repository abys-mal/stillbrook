import type { ProgressSummary } from './ledger';

type Copy = readonly [string, string, string];
interface Achievement {
  id: string;
  group: 'reading' | 'memory' | 'time' | 'plan';
  name: Copy;
  detail: Copy;
  earned(summary: ProgressSummary): boolean;
}
const gospel = ['MAT', 'MRK', 'LUK', 'JHN'];
const pentateuch = ['GEN', 'EXO', 'LEV', 'NUM', 'DEU'];

export const achievements: Achievement[] = [
  { id: 'chapters-10', group: 'reading', name: ['Along the River', '沿河而行', '沿河而行'],
    detail: ['Complete 10 different chapters.', '完成十章不同的经文。', '完成十章不同的經文。'], earned: (s) => s.chapters >= 10 },
  { id: 'first-book', group: 'reading', name: ['From First Page to Last', '从第一页到最后一页', '從第一頁到最後一頁'],
    detail: ['Complete every chapter in one book.', '完成一卷书的每一章。', '完成一卷書的每一章。'], earned: (s) => s.books.length >= 1 },
  { id: 'gospel', group: 'reading', name: ['The Good News', '福音', '福音'],
    detail: ['Complete one of the four Gospels.', '完成四卷福音书中的一卷。', '完成四卷福音書中的一卷。'], earned: (s) => gospel.some((id) => s.books.includes(id)) },
  { id: 'pentateuch', group: 'reading', name: ['In the Beginning', '起初', '起初'],
    detail: ['Complete the five books of the Pentateuch.', '完成摩西五经。', '完成摩西五經。'], earned: (s) => pentateuch.every((id) => s.books.includes(id)) },
  { id: 'bible', group: 'reading', name: ['The Whole Story', '完整的经卷', '完整的經卷'],
    detail: ['Complete all 66 books of the Bible.', '完成圣经六十六卷。', '完成聖經六十六卷。'], earned: (s) => s.books.length === 66 },
  { id: 'learned-10', group: 'memory', name: ['Words to Keep', '存记的话语', '存記的話語'],
    detail: ['Learn 10 Scripture cards.', '学会十张经文卡片。', '學會十張經文卡片。'], earned: (s) => s.learned >= 10 },
  { id: 'mastered-10', group: 'memory', name: ['Words Rooted Deep', '深扎的话语', '深扎的話語'],
    detail: ['Master 10 Scripture cards.', '掌握十张经文卡片。', '掌握十張經文卡片。'], earned: (s) => s.mastered >= 10 },
  { id: 'streak-7', group: 'time', name: ['A Week of Returning', '一周的回归', '一週的回歸'],
    detail: ['Reach a seven-day streak.', '达到七天连续记录。', '達到七天連續紀錄。'], earned: (s) => s.streak.longest >= 7 },
  { id: 'streak-30', group: 'time', name: ['A Month of Returning', '一月的回归', '一月的回歸'],
    detail: ['Reach a thirty-day streak.', '达到三十天连续记录。', '達到三十天連續紀錄。'], earned: (s) => s.streak.longest >= 30 },
  { id: 'streak-100', group: 'time', name: ['A Hundred Days in Rhythm', '百日同行', '百日同行'],
    detail: ['Reach a hundred-day streak.', '达到一百天连续记录。', '達到一百天連續紀錄。'], earned: (s) => s.streak.longest >= 100 },
  { id: 'active-100', group: 'time', name: ['A Hundred Quiet Moments', '百日静思', '百日靜思'],
    detail: ['Engage with Scripture on 100 different days.', '在一百个不同的日子中与经文相伴。', '在一百個不同的日子中與經文相伴。'], earned: (s) => s.streak.activeDays >= 100 },
  { id: 'plan', group: 'plan', name: ['The Path Taken', '走过的路', '走過的路'],
    detail: ['Finish a Scripture reading plan.', '完成一份经文阅读计划。', '完成一份經文閱讀計畫。'], earned: (s) => s.plans >= 1 },
];
