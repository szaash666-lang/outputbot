// Deterministic colloquial-name → Windows-standard-name hints for the planner.
// Users say 画板 / 黑窗口 / 我的电脑; the Start menu and UIA cards only match
// 画图 / 命令提示符 / 此电脑, so a correctly transcribed goal can still name a
// thing that does not exist on screen. This is the input side of the same class
// as speech hotwords (speech-hotwords.mjs fixes what ASR misheard; this fixes
// what the user deliberately called differently). Hints are advisory prompt text
// for the vision and Valen planners on Windows. Dispatch keeps the original text.
// Ambiguous bare words (白板 / 待办 / 表格) are intentionally excluded.
// Sources: Microsoft Learn deprecated-features & Windows 11 version history,
// plus live Win11 26300 Start-menu checks (2026-12).

// colloquial (match-ready lowercase) → [Windows standard name, note]
const WINDOWS_TERMS = {
  画板: ['画图', '「画板/画图板/小画家/画笔」在 Windows 里都叫「画图」(mspaint)'],
  画图板: ['画图', ''],
  小画家: ['画图', ''],
  画笔: ['画图', ''],
  绘画软件: ['画图', ''],
  油漆板: ['画图', ''],
  写字板: ['记事本', '写字板(WordPad)已随 Windows 11 24H2 移除；纯文本用记事本，富文本用 Word'],
  黑窗口: ['命令提示符', ''],
  黑框: ['命令提示符', ''],
  黑框框: ['命令提示符', ''],
  'dos窗口': ['命令提示符', 'cmd 不是 DOS，只是兼容 DOS 命令'],
  命令行窗口: ['命令提示符', ''],
  蓝窗口: ['PowerShell', ''],
  终端窗口: ['终端', 'Windows Terminal'],
  音乐播放器: ['媒体播放器', ''],
  视频播放器: ['媒体播放器', ''],
  groove: ['媒体播放器', 'Groove 音乐已更名为「媒体播放器」'],
  groove音乐: ['媒体播放器', ''],
  相册: ['照片', ''],
  图片查看器: ['照片', ''],
  看图软件: ['照片', ''],
  录音软件: ['录音机', ''],
  录音笔: ['录音机', ''],
  摄像头: ['相机', '指自带拍照应用时；指硬件时另说'],
  照相机: ['相机', ''],
  便签: ['便笺', ''],
  便利贴: ['便笺', ''],
  小娜: ['Copilot', 'Cortana(小娜)已停用'],
  语音助手: ['Copilot', ''],
  邮件: ['Outlook', '邮件/日历应用已被 Outlook（新版）取代'],
  邮箱: ['Outlook', ''],
  应用商店: ['Microsoft Store', ''],
  微软商店: ['Microsoft Store', ''],
  商店: ['Microsoft Store', ''],
  截图软件: ['截图工具', ''],
  截屏工具: ['截图工具', ''],
  snip: ['截图工具', ''],
  视频剪辑: ['Clipchamp', ''],
  剪辑软件: ['Clipchamp', ''],
  游戏栏: ['Xbox Game Bar', 'Win+G'],
  游戏平台: ['Xbox', ''],
  我的电脑: ['此电脑', ''],
  这台电脑: ['此电脑', ''],
  计算机: ['此电脑', ''],
  文件管理器: ['文件资源管理器', ''],
  资源管理器: ['文件资源管理器', ''],
  网上邻居: ['网络', ''],
  网络邻居: ['网络', ''],
  安全中心: ['Windows 安全中心', ''],
  defender: ['Windows 安全中心', ''],
  杀毒: ['Windows 安全中心', '指系统自带防护时；装有第三方杀软则另当别论'],
  服务管理器: ['服务', 'services.msc'],
  注册表: ['注册表编辑器', 'regedit'],
  组策略: ['本地组策略编辑器', 'gpedit.msc'],
  计划任务: ['任务计划程序', ''],
  定时任务: ['任务计划程序', ''],
  磁盘碎片: ['碎片整理', '条目名「对驱动器进行优化和碎片整理」'],
  碎片清理: ['碎片整理', ''],
  远程连接: ['远程桌面连接', 'mstsc'],
  远程协助: ['快速助手', ''],
  诊断工具: ['DirectX 诊断工具', 'dxdiag'],
  启动项: ['启动', '任务管理器「启动」页 或 设置>应用>启动'],
  开机启动: ['启动', ''],
  开机自启: ['启动', ''],
  默认程序: ['默认应用', ''],
  默认软件: ['默认应用', ''],
  睡眠设置: ['电源', '笔记本显示为「电源和电池」'],
  电源和睡眠: ['电源', 'Windows 11 已改为「电源/电源和电池」'],
  无线网络: ['Wi-Fi', ''],
  wifi: ['Wi-Fi', ''],
  wifi设置: ['Wi-Fi', ''],
  局域网: ['以太网', ''],
  蓝牙设置: ['蓝牙和其他设备', ''],
  打印机设置: ['打印机和扫描仪', ''],
  扫描仪设置: ['扫描仪和照相机', ''],
  鼠标设置: ['鼠标', ''],
  触摸板设置: ['触摸板', ''],
  键盘设置: ['键盘', ''],
  指针: ['鼠标指针', ''],
  手写板: ['触摸键盘', 'TabTip；纯键盘模拟另用「屏幕键盘」(osk)'],
  专注助手: ['请勿打扰', 'Windows 11 22H2 起「专注助手」拆分为「请勿打扰」和「专注」'],
  勿扰模式: ['请勿打扰', ''],
  壁纸: ['背景', '个性化>背景'],
  桌面背景: ['背景', ''],
  屏保: ['屏幕保护程序', ''],
  锁屏: ['锁屏界面', ''],
  读屏: ['讲述人', ''],
  'windows更新': ['Windows 更新', ''],
  系统更新: ['Windows 更新', ''],
  打补丁: ['Windows 更新', ''],
  恢复出厂: ['恢复', '设置>系统>恢复>重置此电脑'],
  重置系统: ['恢复', ''],
  还原点: ['创建还原点', '系统属性>系统保护'],
  沙盒: ['Windows 沙盒', ''],
  虚拟机: ['Hyper-V 管理器', '需先启用 Hyper-V 功能'],
  'linux子系统': ['Windows Subsystem for Linux', '搜 wsl 也行'],
  磁盘加密: ['BitLocker', '笔记本常见为「设备加密」'],
  时区: ['日期和时间', ''],
  时间设置: ['日期和时间', ''],
  uac: ['用户账户控制', '搜「用户账户控制设置」'],
  用户设置: ['账户', ''],
  家长控制: ['Microsoft 家族安全', ''],
  意见反馈: ['反馈中心', ''],
  投屏: ['投放', 'Win+K；反向接收叫「投影到此电脑」'],
  安全模式: ['恢复', '经 恢复>高级启动 重启进入'],
}

const OS_TABLES = { win32: WINDOWS_TERMS }

export function standardTerm(name, platform = process.platform) {
  const hit = OS_TABLES[platform]?.[String(name ?? '').trim().toLowerCase()]
  return hit ? hit[0] : undefined
}

// Colloquial words present in the goal, mapped to their standard names.
// No hint when the goal already uses the standard name. Capped to stay cheap.
export function termHints(goal, platform = process.platform, cap = 4) {
  return matched(goal, OS_TABLES[platform], cap).map(([, standard, note]) =>
    note ? `${standard}｜${note}` : standard,
  )
}

// Compact "colloquial→standard" pairs, for short-prompt fast paths (Valen).
export function termPairs(goal, platform = process.platform, cap = 4) {
  return matched(goal, OS_TABLES[platform], cap).map(([colloq, standard]) => `${colloq}→${standard}`)
}

// Keep literal text and references to tools inside an app (e.g. 选中画笔)
// out of launcher hints. A bare name or list of names is also a valid query.
function appReference(text, name) {
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + name.length)) {
    const before = text.slice(0, i).trimEnd()
    const after = text.slice(i + name.length)
    if (before.endsWith('在') && /^[里中上]/.test(after)) return true
    if (/(?:打开|启动|运行|调出|进入|切换到|唤起|\bopen|\blaunch)$/.test(before) &&
        /^(?:$|[\s，。！？、,;；.!?]|然后|并|再|里|中)/.test(after)) return true
  }
  return false
}

function matched(goal, table, cap) {
  if (!table || cap <= 0) return []
  const request = typeof goal === 'string' ? goal : goal?.revisions?.at(-1) ?? goal?.originalRequest
  const low = String(request ?? '').toLowerCase().trim().replace(/"[^"]*"|'[^']*'|“[^”]*”|「[^」]*」|『[^』]*』/g, '""')
  const names = low.split(/[\s、，,]+/)
  const list = names.every((name) => Object.hasOwn(table, name))
  const seen = new Set()
  const hits = []
  for (const [colloq, [standard, note]] of Object.entries(table)) {
    if (seen.has(standard) || !(list ? names.includes(colloq) : appReference(low, colloq))) continue
    // 画图 contained in 画图板 is not a separate mention of the standard name.
    if (low.replaceAll(colloq, ' ').includes(standard.toLowerCase())) continue
    seen.add(standard)
    hits.push([colloq, standard, note])
    if (hits.length >= cap) break
  }
  return hits
}
