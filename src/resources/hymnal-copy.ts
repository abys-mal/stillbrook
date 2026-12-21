import type { Language } from '../lib/profile';
import { localize, type Localized } from './model';

const labels = {
  lyricOptions: ['Lyric display', '歌词显示', '歌詞顯示'],
  personalOptions: ['Personal hymn options', '个人诗歌选项', '個人詩歌選項'],
  emptyPlaylist: ['Open any hymn and choose Add to playlist to start this list.', '打开诗歌并选择加入歌单，即可开始整理。', '開啟詩歌並選擇加入歌單，即可開始整理。'],
  hymnCount: ['Hymns · {count}', '诗歌 · {count}', '詩歌 · {count}'],
  recent: ['Recently opened hymns', '最近打开的诗歌', '最近開啟的詩歌'],
  clearRecent: ['Clear recent hymns', '清除最近诗歌', '清除最近詩歌'],
  viewScore: ['View sheet music', '查看乐谱', '查看樂譜'],
  fitPage: ['Fit page', '适合页面', '符合頁面'],
  fitWidth: ['Fit width', '适合宽度', '符合寬度'],
  zoomIn: ['Zoom in', '放大', '放大'],
  zoomOut: ['Zoom out', '缩小', '縮小'],
  print: ['Print page', '打印本页', '列印本頁'],
  printError: ['This page could not be prepared for printing.', '无法准备本页以供打印。', '無法準備本頁以供列印。'],
  download: ['Download score', '下载乐谱', '下載樂譜'],
  expand: ['Expand viewer', '扩大查看器', '擴大檢視器'],
  collapse: ['Restore viewer size', '恢复查看器大小', '恢復檢視器大小'],
  retryScore: ['Retry score', '重新打开乐谱', '重新開啟樂譜'],
  scoreError: ['This score could not be opened.', '无法打开此乐谱。', '無法開啟此樂譜。'],
  prevPage: ['Previous page', '上一页', '上一頁'],
  nextPage: ['Next page', '下一页', '下一頁'],
  create: ['Create', '创建', '建立'],
  createAndAdd: ['Create and add', '创建并添加', '建立並加入'],
  rename: ['Rename playlist', '重命名播放列表', '重新命名播放清單'],
  delete: ['Delete playlist', '删除播放列表', '刪除播放清單'],
  nameRequired: ['Enter a playlist name.', '请输入播放列表名称。', '請輸入播放清單名稱。'],
  nameTaken: ['A playlist already uses this name.', '已有同名的播放列表。', '已有同名的播放清單。'],
  saveFailed: ['The playlist change could not be saved.', '无法保存播放列表的更改。', '無法儲存播放清單的變更。'],
  add: ['Add hymn', '添加诗歌', '加入詩歌'],
  added: ['Added to playlist.', '已添加到播放列表。', '已加入播放清單。'],
  deleteExplain: ['The hymns will remain in your hymnal.', '这些诗歌会保留在诗歌集中。', '這些詩歌會保留在詩歌集中。'],
} satisfies Record<string, Localized>;

export function hymnalCopy(language: Language) {
  return Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, localize(value, language)])) as
    Record<keyof typeof labels, string>;
}
