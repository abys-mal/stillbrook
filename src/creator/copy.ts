import type { Language } from '../lib/profile';

const words = {
  title:["Verse images","经文图片","經文圖片"], short:["Create","创作","創作"], open:["Create verse image","制作经文图片","製作經文圖片"],
  editImage:["Edit image","编辑图片","編輯圖片"], fitMode:["Photo fit","照片适配","照片適配"], tintMode:["Tint style","色调样式","色調樣式"],
  preview:["Live preview","实时预览","實時預覽"], studio:["Verse Image Creator","经文图片工作室","經文圖片工作室"],
  undo:["Undo","撤销","撤銷"], redo:["Redo","重做","重做"], designs:["Saved designs","已保存的设计","已保存的設計"],
  save:["Save design","保存设计","保存設計"], saveAs:["Save a copy","另存副本","另存副本"], createName:["Design name","设计名称","設計名稱"],
  cancel:["Cancel","取消","取消"], saved:["Design saved on this device.","设计已保存在此设备。","設計已保存在此設備。"],
  draft:["Draft saved on this device","草稿已保存在此设备","草稿已保存在此設備"], storage:["Could not save to this device.","无法保存至此设备。","無法保存至此設備。"],
  passage:["Scripture","经文","經文"], reference:["Scripture reference","经文出处","經文出處"], select:["Set passage","选择段落","選擇段落"],
  invalid:["Enter a valid verse or range, such as Psalm 23:1–3.","请输入有效经节或范围，例如诗篇23:1–3。","請輸入有效經節或範圍，例如詩篇23:1–3。"],
  long:["This passage is too long to read at this size. Try a shorter range or a taller canvas.","此段经文在当前尺寸下太长。请选择更短的段落或更高的画布。","此段經文在當前尺寸下太長。請選擇更短的段落或更高的畫布。"],
  missing:["The selected edition has no text for this range.","所选译本没有此范围的经文。","所選譯本沒有此範圍的經文。"],
  loadIssue:["This passage could not be loaded.","无法载入此段经文。","無法載入此段經文。"], loading:["Preparing preview…","正在准备预览…","正在準備預覽…"],
  format:["Canvas format","画布格式","畫布格式"], square:["Square","正方形","正方形"], portrait:["Portrait","竖版","豎版"],
  phone:["Phone wallpaper","手机壁纸","手機壁紙"], landscape:["Landscape","横版","橫版"], desktop:["Desktop wallpaper","桌面壁纸","桌面壁紙"],
  uhd:["4K wallpaper","4K 壁纸","4K 壁紙"], custom:["Custom","自定义","自定義"], width:["Width in pixels","宽度（像素）","寬度（像素）"], height:["Height in pixels","高度（像素）","高度（像素）"],
  invalidSize:["Use 480–4096 pixels per side and up to 12 megapixels.","每边应为 480–4096 像素，总面积不超过 1200 万像素。","每邊應爲 480–4096 像素，總面積不超過 1200 萬像素。"],
  background:["Background","背景","背景"], gallery:["Browse backgrounds","浏览背景","瀏覽背景"], all:["All","全部","全部"], personal:["Import photo","导入照片","導入照片"],
  importError:["Choose a valid JPEG, PNG or WebP image under 20 MB and 32 megapixels.","请选择小于 20 MB 且不超过 3200 万像素的有效 JPEG、PNG 或 WebP 图片。","請選擇小於 20 MB 且不超過 3200 萬像素的有效 JPEG、PNG 或 WebP 圖片。"],
  backgroundError:["This background could not be loaded.","无法载入此背景。","無法載入此背景。"],
  focus:["Crop and position","裁剪与位置","裁剪與位置"], cover:["Fill canvas","填满画布","填滿畫布"], contain:["Fit entire photo","显示整张照片","顯示整張照片"],
  zoom:["Photo zoom","照片缩放","照片縮放"], panX:["Photo horizontal position","照片水平位置","照片水平位置"], panY:["Photo vertical position","照片垂直位置","照片垂直位置"],
  templates:["Templates","模板","模板"], nature:["Quiet nature","宁静自然","寧靜自然"], classic:["Classic","经典","經典"],
  minimal:["Minimal","简约","簡約"], modern:["Modern","现代","現代"], bilingual:["Bilingual","双语","雙語"], dusk:["Dusk","暮色","暮色"], airy:["Light & airy","明亮轻盈","明亮輕盈"],
  restore:["Restore template","恢复模板","恢復模板"], reset:["Reset","重置","重置"], layout:["Typography","排版","排版"],
  mode:["Language layout","语言布局","語言佈局"], english:["English","英语","英語"], chinese:["Chinese","中文","中文"], both:["Bilingual","双语","雙語"],
  englishEdition:["English translation","英语译本","英語譯本"], chineseEdition:["Chinese translation","中文译本","中文譯本"],
  chineseFirst:["Chinese first","中文在前","中文在前"], textColor:["Text color","文字颜色","文字顏色"], alignment:["Alignment","对齐方式","對齊方式"],
  left:["Left","左对齐","左對齊"], center:["Center","居中","居中"], right:["Right","右对齐","右對齊"],
  x:["Text horizontal position","文字水平位置","文字水平位置"], y:["Text vertical position","文字垂直位置","文字垂直位置"],
  advanced:["Fine adjustments","精细调整","精細調整"], latinFont:["English font","英文字体","英文字體"], chineseFont:["Chinese font","中文字体","中文字體"],
  serif:["Serif","衬线","襯線"], sans:["Sans serif","无衬线","無襯線"], size:["English text size","英文文字大小","英文文字大小"], chineseSize:["Chinese text size","中文文字大小","中文文字大小"],
  spacing:["Line spacing","行距","行距"], small:["Small","小号","小號"], bold:["Bold","加粗","加粗"], referenceStyle:["Reference style","出处样式","出處樣式"],
  shadow:["Soft text shadow","柔和文字阴影","柔和文字陰影"], overlay:["Background tint","背景色调","背景色調"], dim:["Darken","变暗","變暗"], light:["Lighten","提亮","提亮"],
  gradient:["Gradient strength","渐变浓度","漸變濃度"], export:["Export","导出","導出"], exportFormat:["File type","文件类型","文件類型"],
  quality:["JPEG quality","JPEG 质量","JPEG 質量"], download:["Save image","保存图片","保存圖片"], clipboard:["Copy PNG","复制 PNG","複製 PNG"],
  exported:["Image saved or download started.","图片已保存或已开始下载。","圖片已保存或已開始下載。"], copied:["PNG copied to clipboard.","PNG 已复制到剪贴板。","PNG 已複製到剪貼板。"],
  cuvRights:["Chinese Union Version images are for this local preview. Check quotation permissions before sharing.","和合本经文图片仅用于本机预览。分享前请确认引文许可。","和合本經文圖片僅用於本機預覽。分享前請確認引文許可。"],
  exportError:["The image could not be exported.","无法导出此图片。","無法導出此圖片。"], copyError:["The clipboard is unavailable here. You can save the image instead.","此处无法使用剪贴板，可以保存图片。","此處無法使用剪貼板，可以保存圖片。"],
  close:["Close","关闭","關閉"], credits:["Background credits","背景来源","背景來源"], supported:["JPEG, PNG or WebP","JPEG、PNG 或 WebP","JPEG、PNG 或 WebP"],
  lakes:["Lakes","湖泊","湖泊"], mountains:["Mountains","山脉","山脈"], forests:["Forests","森林","森林"], meadows:["Meadows","草甸","草甸"],
  rivers:["Rivers","河流","河流"], sunsets:["Sunrise & dusk","朝霞与暮色","朝霞與暮色"], coast:["Ocean & coast","海洋与海岸","海洋與海岸"], clouds:["Open skies","开阔天空","開闊天空"],
  textures:["Textures","纹理","紋理"], devotional:["Devotional","灵修","靈脩"],
} as const;

export type CreatorCopy = Record<keyof typeof words, string>;
const localized: Partial<Record<Language, CreatorCopy>> = {};
export function creatorCopy(language: Language): CreatorCopy {
  const index = language === 'en' ? 0 : language === 'zh-Hans' ? 1 : 2;
  return localized[language] ??= Object.fromEntries(Object.entries(words)
    .map(([key, values]) => [key, values[index]])) as CreatorCopy;
}
