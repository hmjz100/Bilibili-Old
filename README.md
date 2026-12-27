<div align="center">
<img width="90" src="https://raw.githubusercontent.com/hmjz100/Bilibili-Old-Player/dev/bilibiliplayer/images/ploading.gif" style="background:white" alt="logo">

# Bilibili-Old (Classic)
### 经典焕新生

恢复旧版哔哩哔哩页面、小电视播放器，为了那些念旧的人。

![Windows 11](https://img.shields.io/badge/Microsoft_Windows_11-pass-green.svg?longCache=true) ![Chrome 111](https://img.shields.io/badge/Google_Chrome_111-pass-green.svg?longCache=true) ![Tampermonkey 4.18](https://img.shields.io/badge/Tampermonkey_4.18-pass-green.svg?longCache=true)  ![Manifest V3](https://img.shields.io/badge/Manifest_V3-pass-green.svg?longCache=true)  
</div>

## 食用
以下两种方式二选一即可。

### 金丝雀版 (最新构建)

由 nightly.link 支持的下载：[用户脚本构建](https://nightly.link/hmjz100/Bilibili-Old/workflows/userjs/dev/Bilibili-Old-UserJS.zip) | 
[扩展构建](https://nightly.link/hmjz100/Bilibili-Old/workflows/extension/dev/Bilibili-Old-Extension.zip)

用户脚本下载完成后会是一个 zip 压缩包，将此压缩包在用户脚本管理器（如篡改猴、暴力猴、脚本猫）中，以 “Zip 导入” 形式导入安装即可使用。

此外，还可以在 [Actions 构建](https://github.com/hmjz100/Bilibili-Old/actions) 中的用户脚本构建中取到未经压缩的 main.user.js 用户脚本。


### 正式版
目前 Bug 太多，还不打算做。

---
## 功能

1. 恢复旧版页面
   - [B站主页](https://www.bilibili.com) 
   - av/BV：[av2](https://www.bilibili.com/video/av2)
   - bangumi：[ss3398](https://www.bilibili.com/bangumi/play/ss3398/ "冰菓")
   - 稍后再看
   - [全站排行榜](https://www.bilibili.com/ranking)
   - 嵌入式播放器：[拜年祭2021](https://www.bilibili.com/festival/2022bnj)
   - 专栏
   - 搜索
   - ~~播单~~
   - ~~mylist~~
2. 基于旧版页面的修复及增强
   - 模拟新版
      - 视频合集（使用播单模拟）
      - 播放全部（使用播单模拟）
   - 弹幕
      - protobuf 弹幕支持
      - 反查弹幕发送者
      - 互动弹幕支持
      - ~~全弹幕装填~~
      - 在线弹幕加载
      - 本地弹幕加载
      - 代码弹幕支持
   - 播放器
      - AVC、HEVC 或 AV1 编码切换支持
      - CC 字幕支持
      - 分段进度条支持
      - 解除播放限制：港澳台/APP/东南亚（泰区）
      - 替换 UPOS 服务器
      - 自动化功能：展开弹幕列表、滚动到播放器、宽屏、关弹幕、播放、网页全屏、记忆播放速率、跳过充电鸣谢
      - 本地视频文件播放
      - 空降助手（SponsorBlock）：空降跳过、视频卡片胶囊标识，多服务器回退
   - 修复/修改
      - 全局替换回旧版顶栏
      - ~~评论区翻页支持~~
      - UP主列表支持
      - 动态 banner 支持
      - bangumi 分集数据
      - 主页个性化推荐
      - 港澳台新番时间表
      - 访问受限 UP 主空间
      - 账户注册时间显示
      - 相簿地址还原
      - 获取失效视频信息
      - BV、av 互转
      - URL 垃圾参数清理
      - 日志上报拦截
      - 港澳台 bangumi 搜索
   - 直播
      - 禁止 P2P 上传
      - 禁止挂机检测
      - 过滤动态中的直播回放
   - 下载视频、封面、弹幕和字幕

---
## 问题
**以下问题这里可能处于并将长期处于无法解决状态，请多担待！**
1. 恢复旧版页面前，新版页面可能一闪而过。
2. 恢复后的页面可能被新版页面残留脚本、样式破坏，请通过刷新缓解。
3. 原生旧版播放器已获取不到 90 分钟后的弹幕池，所以如非必要请使用重构播放器。
4. **充电、B 币支付等功能在可能已失去维护，请不要使用或者移步新版页面！**
5. 一些功能由于 API 的失效做不到完全还原，只能尽可能寻求替代方案。

---
## 更新
记录从旧版页面被抛弃以来B站的一些修改。
- 2019 年 12 月 09 日：弃用旧版 av、Bangumi 改版，万恶之始。
- 2019 年 12 月 24 日：弃用旧版稍后再看，借由稍后再看恢复旧版页面的方法失效。
- 2020 年 03 月 23 日：启用 BV 号，av 自增变为乱序。
- 2020 年 04 月 04 日：启用旧版主页，正巧是清明节。
- 2020 年 04 月 23 日：升级 4K 画质。
- 2020 年 04 月 28 日：404 playlist 播单，原生旧版页面彻底消失。
- 2020 年 05 月 21 日：启用 protobuf 弹幕，大量高级弹幕/代码弹幕丢失，xml 弹幕 90 分钟后的部分丢失。
- 2020 年 07 月 13 日：推出 medialist 页面，下调稍后再看入口并合并。
- 2020 年 07 月 29 日：弃用播放器抖动小电视 Loading 图，启用新 slogan：你感兴趣的视频都在B站。
- 2020 年 08 月 25 日：风控 bangumi 主机接口，并入 api 主机接口。
- 2020 年 09 月 23 日：启用互动弹幕、弹幕弹窗。
- 2020 年 10 月 14 日：弃用旧版全站排行榜，强制重定向到热门页面。
- 2020 年 10 月 27 日：弃用评论区右上角快速翻页功能。
- 2020 年 11 月 20 日：启用评论区 av/BV 转化为标题。
- 2020 年 12 月 03 日：404 mylist 播放列表。
- 2021 年 02 月 08 日：启用 protobuf 历史弹幕，超过每日上限的历史弹幕消失。
- 2021 年 04 月 14 日：弃用旧版嵌入式播放器。
- 2021 年 04 月 21 日：弃用评论区翻页，启用瀑布流评论。
- 2021 年 07 月 01 日：和谐翻页评论接口，上古按“评论数”排序评论彻底失效。
- 2021 年 07 月 15 日：升级 Bangumi 播放器版本 3.0。
- 2021 年 08 月 02 日：启用 HEVC 软解支持，网页端播放 HEVC 源成为可能。
- 2021 年 09 月 28 日：启用杜比视界/杜比音效支持。
- 2021 年 12 月 03 日：升级 8K 画质。
- 2022 年 01 月 24 日：启用 av1 视频编码。
- 2022 年 02 月 16 日：和谐评论接口，无法再获取评论楼层数。
- 2022 年 07 月 05 日：启用 HiRes 无损音频支持。
- 2022 年 11 月 02 日：弃用新视频 flv 封装。
- ... 此处省略
- xxxx 年 xx 月 xx 日：新增了一些替代老接口的接口，使用了新的 WBI 算法签名风控。
- xxxx 年 xx 月 xx 日：分区页面被改写为新版。
- xxxx 年 xx 月 xx 日：为一些动画增加了智能修复画质。
- xxxx 年 xx 月 xx 日：未登录状态下，旧版评论区接口仅能获取前三条热门评论。
- xxxx 年 xx 月 xx 日：弃用主页推广卡片，返回空内容。
- xxxx 年 xx 月 xx 日：改变评论区、搜索的排序算法。
- 2026 年 06 月 01 日：旧版历史记录页面被强制跳转到新版。
- 2026 年 10 月 xx 日：动态页面被改写为新版。

---
## 开发
参见[开发者文档](https://github.com/hmjz100/Bilibili-Old/blob/master/.github/contributing.md)。

---
## 致谢
- [MotooriKashin](//github.com/MotooriKashin) - 原项目的作者，感谢他的工作。
- [Wayback Machine](https://archive.org/web/) - 对哔哩哔哩旧版页面及模块的存档
- [protobufjs](https://github.com/protobufjs/protobuf.js) - protobuf.js 库
- [toastr](https://github.com/CodeSeven/toastr/) - 浮动通知库
- [bilibiliOldPlayer](https://github.com/indefined/UserScripts) - 原型参考及指导
- [BiliPlus](https://www.biliplus.com/) - 第三方接口
- [Bilibilijj](https://www.jijidown.com/) - 第三方接口
- [如何看待 2020 年 3 月 23 日哔哩哔哩将稿件的「av 号」变更为「BV 号」？ - mcfx的回答 - 知乎](https://www.zhihu.com/question/381784377/answer/1099438784) - av/BV 互转算法
- [YouTube Links](https://greasyfork.org/zh-CN/scripts/5566) - 下载面板参考
- [用crc彩虹表反向B站弹幕“匿名”？我不想浪费内存，但是要和彩虹表一样快！](https://moepus.oicp.net/2016/11/27/crccrack/) - CRC 逆向原理
- [BiliBili_crc2mid](https://github.com/esterTion/BiliBili_crc2mid) - CRC 逆向算法来源
- [解除 B 站区域限制](https://greasyfork.org/scripts/25718) - 解除视频限制功能参考
- [LINUX DO 社区](https://linux.do/) - 开源推广

--- 
## 开源许可
[MIT License](https://opensource.org/licenses/MIT)