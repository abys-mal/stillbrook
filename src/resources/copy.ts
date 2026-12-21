import type { Language } from '../lib/profile';

const labels = {
  hub:["Resources","资源","資源"], hubIntro:["Read, sing, and explore Scripture at your own pace.","按自己的节奏阅读、歌唱和探索经文。","按自己的節奏閱讀、歌唱和探索經文。"],
  hymnal:["Hymnal","诗歌集","詩歌集"], hymnalIntro:["Historic hymns, scores, and your own song library.","查阅传统圣诗、乐谱与个人诗歌库。","查閱傳統聖詩、樂譜與個人詩歌庫。"],
  plans:["Reading Plans","读经计划","讀經計劃"], plansIntro:["Follow a reading path or set a pace of your own.","选择读经路径，或安排自己的节奏。","選擇讀經路徑，或安排自己的節奏。"],
  collections:["Scripture Collections","经文合集","經文合集"], collectionsIntro:["Explore related passages and keep collections of your own.","阅读主题相关的经文，也可保存个人合集。","閱讀主題相關的經文，也可保存個人合集。"],
  quizzes:["Bible Quizzes","圣经问答","聖經問答"], quizzesIntro:["Learn through thoughtful questions, with Scripture close at hand.","通过精心编排的问题学习，并随时查阅经文。","通過精心編排的問題學習，並隨時查閱經文。"],
  daily:["Daily Scripture Challenge","每日圣经挑战","每日聖經挑戰"], dailyIntro:["Five questions to explore today.","今日五道探索题。","今日五道探索題。"],
  searching:["Search","搜索","搜索"], all:["All","全部","全部"], en:["English","英语","英語"], chinese:["Chinese","中文","中文"], lyrics:["Lyrics","歌词","歌詞"],
  simplified:["Simplified Chinese","简体中文","簡體中文"], traditional:["Traditional Chinese","繁体中文","繁體中文"], bilingual:["Bilingual lyrics","双语歌词","雙語歌詞"],
  author:["Author or source","作者或出处","作者或出處"], number:["Hymn number","诗歌编号","詩歌編號"], searchHymns:["Search title, lyrics, author, or number","搜歌名、歌词、作者或编号","搜歌名、歌詞、作者或編號"],
  favorites:["Favorites","收藏","收藏"], favorite:["Add favorite","加入收藏","加入收藏"], unfavorite:["Remove favorite","取消收藏","取消收藏"],
  playlists:["Playlists","歌单","歌單"], newPlaylist:["New playlist","新歌单","新歌單"], playlistName:["Playlist name","歌单名称","歌單名稱"], addPlaylist:["Add to playlist","加入歌单","加入歌單"],
  present:["Present lyrics","投影歌词","投影歌詞"], sheet:["Sheet music","乐谱","樂譜"], audio:["Local audio","本地音频","本地音頻"], medium:["Medium","中等","中等"],
  personal:["Personal","个人","個人"], importHymn:["Import personal hymn","导入个人圣诗","導入個人聖詩"], edit:["Edit","编辑","編輯"], remove:["Remove","移除","移除"],
  save:["Save","保存","保存"], cancel:["Cancel","取消","取消"], back:["Back","返回","返回"], close:["Close","关闭","關閉"], title:["Title","名称","名稱"],
  empty:["No results. Try a different search or filter.","没有结果。请尝试其他搜索词或筛选项。","沒有結果。請嘗試其他搜索詞或篩選項。"],
  none:["Nothing saved here yet.","这里还没有保存的内容。","這裏還沒有保存的內容。"], loading:["Opening resources…","正在打开资源…","正在打開資源…"],
  error:["This resource could not be opened or saved. Please try again.","无法打开或保存此资源，请重试。","無法打開或保存此資源，請重試。"],
  invalid:["Check the entered text, date, or references.","请检查输入的文字、日期或经文出处。","請檢查輸入的文字、日期或經文出處。"],
  mediaError:["Choose a supported score or audio file up to 16 MiB.","请选择不超过 16 MiB 的受支持乐谱或音频文件。","請選擇不超過 16 MiB 的受支持樂譜或音頻文件。"],
  lyricFile:["Import lyrics from a text file","从文本文件导入歌词","從文本文件導入歌詞"], lyricFileError:["Choose a UTF-8 text file under 100 KiB.","请选择小于 100 KiB 的 UTF-8 文本文件。","請選擇小於 100 KiB 的 UTF-8 文本文件。"],
  font:["Lyric size","歌词字号","歌詞字號"], language:["Language","语言","語言"], verses:["Lyrics. Leave a blank line between stanzas.","歌词。请在诗节之间留一空行。","歌詞。請在詩節之間留一空行。"],
  source:["Source and credits","出处与署名","出處與署名"], choose:["Choose","选择","選擇"], page:["Page","页","頁"],
  start:["Start reading plan","开始读经计划","開始讀經計劃"], startDate:["Start date","开始日期","開始日期"], custom:["Create a custom plan","新建自订计划","新建自訂計劃"],
  active:["Your reading plans","你的读经计划","你的讀經計劃"], presets:["Browse plans","浏览计划","瀏覽計劃"], day:["Day","第几天","第幾天"],
  days:["days","天","天"], assignment:["Assigned reading","指定经文","指定經文"], due:["Recommended today","今日建议","今日建議"], nextReading:["Next reading","下一段经文","下一段經文"],
  pause:["Pause plan","暂停计划","暫停計劃"], resume:["Resume plan","继续计划","繼續計劃"], paused:["Paused","已暂停","已暫停"], mark:["Mark day done","标记当天完成","標記當天完成"],
  undo:["Undo manual mark","撤销手动标记","撤銷手動標記"], marked:["Marked done","已标记完成","已標記完成"], qualified:["Reading recorded","已记录阅读","已記錄閱讀"],
  done:["Plan complete","计划已完成","計劃已完成"], catchUp:["Pick up wherever you’re ready.","从你方便的地方继续。","從你方便的地方繼續。"],
  customHelp:["Enter one day per line. Separate passages on the same day with semicolons. Use references such as John 3:16–21.","每行填写一天；同一天的多段经文用分号分隔，例如约翰福音 3:16–21。","每行填寫一天；同一天的多段經文用分號分隔，例如約翰福音 3:16–21。"],
  completed:["Completed","已完成","已完成"], saving:["Saving…","保存中…","保存中…"], prev:["Previous","上一项","上一項"], next:["Next","下一项","下一項"],
  searchCollections:["Search collections","搜索合集","搜索合集"], newCollection:["New collection","新建合集","新建合集"], references:["Scripture references","经文出处","經文出處"],
  referenceHelp:["Enter one reference or range per line, such as Psalm 23:1–6.","每行填一个出处或范围，例如诗篇 23:1–6。","每行填一個出處或範圍，例如詩篇 23:1–6。"],
  openBible:["Open in Bible","在圣经中打开","在聖經中打開"], read:["Read passage","阅读经文","閱讀經文"], translation:["Bible translation","圣经译本","聖經譯本"],
  annotation:["Verse actions","经文操作","經文操作"], noPassage:["This translation has no text here.","这个译本在此处没有正文。","這個譯本在此處沒有正文。"],
  retryQuizBank:["Retry questions","重新加载题库","重新載入題庫"],
  quizFilters:["Book, testament, and timing","书卷、新旧约与计时","書卷、新舊約與計時"], yourAnswer:["Your answer","你的答案","你的答案"],
  practice:["Quiz practice","问答练习","問答練習"], practiceHelp:["Choose your topics and take as much time as you need.","选择主题，按自己的节奏练习。","選擇主題，按自己的節奏練習。"],
  mode:["Exercise type","题型","題型"], difficulty:["Difficulty","难度","難度"], topic:["Topic","主题","主題"], book:["Bible book","书卷","書卷"], testament:["Testament","新旧约","新舊約"],
  old:["Old Testament","旧约","舊約"], new:["New Testament","新约","新約"], gentle:["Easy","简单","簡單"], challenge:["Hard","较难","較難"],
  choice:["Multiple choice","选择题","選擇題"], boolean:["True or false","判断题","判斷題"], sequence:["Sequence","排序题","排序題"], matching:["Match people and events","配对题","配對題"],
  missing:["Missing words","填词题","填詞題"], identify:["Identify Scripture","辨认经文","辨認經文"], begin:["Start quiz","开始问答","開始問答"], continue:["Resume quiz","继续答题","繼續答題"],
  check:["Check answer","检查答案","檢查答案"], correct:["Correct","答对了","答對了"], correction:["Here is how the passage explains it.","让我们看看经文如何说明。","讓我們看看經文如何說明。"],
  results:["Quiz complete","答题完成","答題完成"], review:["Review missed answers","复查答错的题目","複查答錯的題目"], answer:["Correct answer","正确答案","正確答案"],
  ordering:["Select items in order. Select an item again to move it back.","按顺序选择项目，再次点击可将项目移回。","按順序選擇項目，再次點擊可將項目移回。"],
  timed:["Track elapsed time","记录用时","記錄用時"], elapsed:["Elapsed time","用时","用時"],
  started:["Question","题目","題目"], today:["Today","今天","今天"], latest:["Active reading plan","进行中的读经计划","進行中的讀經計劃"], technical:["Technical validation","技术验证","技術驗證"],
  origins:["Origins and patriarchs","起源与族长","起源與族長"], exodus:["Exodus and wilderness","出埃及与旷野","出埃及與曠野"], history:["Israel’s history","以色列历史","以色列歷史"],
  prophets:["Prophets","先知","先知"], jesus:["Life and teaching of Jesus","耶稣生平与教导","耶穌生平與教導"], church:["Early church","初代教会","初代教會"], letters:["Letters and Revelation","书信与启示录","書信與啓示錄"], wisdom:["Psalms and wisdom","诗篇与智慧书","詩篇與智慧書"],
} as const;

export type ResourceCopy = Record<keyof typeof labels, string>;
const cache: Partial<Record<Language, ResourceCopy>> = {};
export function resourceCopy(language: Language): ResourceCopy {
  const index = language === 'en' ? 0 : language === 'zh-Hans' ? 1 : 2;
  return cache[language] ??= Object.fromEntries(Object.entries(labels)
    .map(([key, values]) => [key, values[index]])) as ResourceCopy;
}
