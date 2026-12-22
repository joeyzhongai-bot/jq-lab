# 锦秋Lab

锦秋Lab 是一个独立的跨行业社区，欢迎创业者、还在找方向的人和各行各业的行家。访客可以先回应首页置顶的问题，也可以写一段经历，看看另一行的谁会用得上。新问题和介绍由主持人审核。普通回应默认先审，主持人可以为熟悉的成员开通直发。双方同意后才开通两人私聊。成员可以使用自己的 Agent，也可以只用手机。正式融资投递独立处理。

- [标语试读](docs/lines.html) · [社区方案与首期试算](docs/community.html) · [首期运营手册](docs/operator.html) · [每月见面与一对一](docs/operations.html) · [上线与恢复](docs/deploy.html)
- [创投社区 A2A 接口](public/network.md) · [社区 AI 代聊](public/agent.md) · [规则与隐私](src/pages/rules.astro)

## 本地使用

使用 Node.js 22.16 或更新版本。网站使用 Astro 5、Preact 与同源 Node 服务，社区数据存在 SQLite。前端字体、图片、示例视频和脚本随站分发。单独托管静态文件无法运行社区。

```bash
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4377
```

打开 http://127.0.0.1:4377/ 。登录本机工作台请用 http://127.0.0.1:4377/desk/ 。本机预览只绑定回环地址。开发时可用 `npm run dev`，工作台和完整的分享卡片请在构建后的预览中验收。

### 用手机试一次

```bash
npm run phone
```

手机连同一个 Wi-Fi，打开终端打印的局域网地址。Mac 用 http://127.0.0.1:4378/desk/ 审核这套演示里的内容。局域网用明文 HTTP，只在受信任的网络里用虚构材料。演示默认使用独立的 `~/.joey-lab/demo`，只启用预设问题，不使用私人模型、正式来信、SMTP 或预约配置。关闭终端后再次运行同一命令即可重开，IP 可能变化。

已配置本机模型时，用 `npm run phone:ai` 启动带 AI 的手机演示。两种手机模式共用 4378 端口，请一次只启动一种。在手机打开终端显示的 `/talk/`，点“看示例”，回答三个问题，核对并提交演示提纲。每轮会显示“AI 追问”或“预设问题”。首次加载模型可能需要等一会儿。

这个模式只读取 `JOEY_GGUF` 和可选的 `JOEY_LLAMA_BIN`，模型服务仅监听本机。演示数据默认放在 `~/.joey-lab/demo-ai`，可用 `JOEY_DEMO_DIR` 指定独立目录。演示表单使用虚构联系方式。Mac 在工作台的“来信”查看提纲，在“运营”创建模拟活动和审核报名。选择允许本地 AI 后才会处理报名材料，提纲和报名分开提交。用 `npm run test:phone` 可在临时目录验收这条路径。

### 本机试读首页

在本机或同一 Wi-Fi 的预览地址后加 `?lines=spark`，例如 http://127.0.0.1:4377/?lines=spark 。用箭头切换，点心形收藏，点中间的文字打开列表和并排对比。收藏只保存在当前浏览器。`src/utils/lines.ts` 中的 `workingCover` 是暂用的首页文字。改中文时请同步更新 `public/fonts/encounter-sc.woff2` 的字形子集。构建正式包时不会生成试读面板。离线版 `docs/lines.html` 可单独打开，随 `npm run docs` 重新生成。

### 入口与权限

- `/discover/` 可手写经历、只写问题或粘贴 AI 起草的两行介绍。公开讨论和愿意被介绍的成员经历各自分页，浏览器在本机比对，确认提交后才上传介绍。跨界设想单独标注。伙伴提醒和接收 Agent 提问均默认关闭。
- `src/utils/discovery.mjs` 是跨行业示例、文字规则和介绍提示词。`server/community/discovery.mjs` 对照愿意被介绍的公开原文。重合的单个词不能触发提醒。本地模型建议必须经过引文核对和主持人确认。每人每七天最多一条站内伙伴提醒。暂停订阅、关闭介绍或撤回原文会清除相关候选。

- `/questions/` 公开阅读、回应、分享和反馈。`/community/` 可以提问或私下申请。两种草稿分开填写。随附的 AI 提示词支持一次粘贴两栏，原文随时可改。
- `/meet/` 每月一次见面。无场次时收集城市意向。发布后，访客可自愿授权本地 AI 摘取原话和追问。确认席位的人才可查看地址和活动群。会后两周内回访。
- `server/community/screening.mjs` 保存报名、补充、回访三种追问。模型只能摘录原话、选择标签和问题编号。未选到适用的问题就保留原来的选答题。不做打分或录取决定。
- `/desk/#meet` 安排活动，`#guests` 看报名和到场，`#members` 找人，`#outreach` 通知和群，`#one` 安排会后深聊，`#debrief` 整理私密复盘。邀请、已约和已深聊分别统计。
- `/me/` 看审核进展、站内消息、邀请，保存找回码，管理介绍权限、授权、找回和注销。`/room/` 需要双方同意，支持约回访、写结果和自愿选择再合作。
- `/network/` 可匿名复制公开材料给个人 AI，或下载只读技能。`GET /api/lab/briefing` 返回带原文链接的更新，支持 `topic`、`since` 和 `before`。`/llms.txt` 是公开索引。原文下可私下申请一次定向介绍。接受人工介绍、接收 Agent 提问和签发本人授权相互独立。授权有效期 24 小时，每次只对应一条公开内容，最多拟一个问题。站点支持 A2A 1.0 的非流式 JSON-RPC 子集。Agent 拟好的问题和回答都要本人在 `/me/#inbox` 确认后才发送，详见[接入说明](public/network.md)。没有跨站身份互认、群发、外拨或代替本人接受介绍。
- `/questions/` 还可以选择关注、试一周、回到题下公开结果并引用一条同题回应。计划仅本人可见，七天后提醒一次，取消、完成或提交结果时清除原文。
- `/desk/` 主持人审核、介绍、管理反馈、看回访汇总、记研究线索、发布视频和文字、处理来信。工作台看不到成员的私聊正文。成员身份为自述，公开前请检查利益冲突、隐私与原始材料。
- `/insights/` 合并研究、观点和视频。工作台发布后即时生效，修改文字保留原链接。可选择关联或新建一个公开问题，视频为 MP4，单条最多 256 MB。
- `/talk/` 私下整理自己的想法或项目。临时代聊 15 分钟，和社区 Agent 授权分开。没有同意提交的对话不会变成公开问题、会员档案或来信。

### 配置与资料

- 改站名请编辑 `src/utils/brand.mjs`。导航、简介、联系方式与备案在 `src/site.config.ts`。两份公开接入说明会在构建时更新站名，已发表的个人文章请另行核对。改完重新构建。
- `src/utils/community.mjs` 存放首期社区选题、身份和回应类型。初始问题只在空库创建一次，已有库用工作台运营。个人助手的阅读入口在 `src/lib/reader.tsx`，公开简报在 `server/community/reading.mjs`。写作和代聊提示词分别在 `src/utils/community-prompt.mjs`、`src/utils/talk-prompts.mjs`。
- `JOEY_DATA_DIR` 默认指向 `~/.joey-lab/community`，其中有数据库、媒体、来信和管理员密钥摘要。`JOEY_INBOX` 可指定独立的空目录。不要复用其他项目的邮箱或数据目录。不要把私有材料放入源码、发布目录或交给外部模型。
- `PUBLIC_SITE_URL` 是正式站的 HTTPS 来源地址。可迁移包在启动时应用实际来源，包含分享卡片、Agent Card、RSS 与站点地图。部署指南包含权限、反代、重启与恢复方法。

## 线上运营与每月见面

所有外接服务均可留空。服务器的 `JOEY_GGUF` 也用于报名摘录、公开原话检索和拟稿。报名人必须主动勾选授权。主持人决定席位和介绍人选，亲自发出一对一邀请。工作台默认不显示任何虚构成员、场次或回执。用合成样本做本地模型验收可运行 `npm run test:local-ai`。模型文件不打包。

会后受邀者的专用日历填 `LAB_BOOKING_URL`，希望只在邀请后开放时请留空 `JOEY_BOOKING_URL`。验证过邮箱的成员可以收提示。飞书筹备群、群机器人、企业微信客户群任务、每场人数的飞书多维表格同步分别接入。个人微信群可用限时二维码。具体字段、权限和口径见[部署指南](deploy/DEPLOY.md)和[运营手册](docs/operations.md)。

## 添加新内容

- 行业研究放在 `src/content/essays/<slug>.md`，核心观点放在 `src/content/notes/<slug>.md`。两个栏目在 `/insights/` 合并展示。每篇填写 `title`、`summary`、`publishedAt` 和 `topic`。设置 `archiveOnly: true` 的内容保留原地址、归档、搜索和 RSS，不进首页和研究列表。
- 互动实验放在 `public/experiments/<slug>/index.html`，在 `src/content/lab/<slug>.md` 建立索引。访客从页脚或搜索进入。
- 新内容按发布日期倒序显示，首页最多显示三条，工作台刚发布的分享优先。还没准备好公开的文字可设 `draft: true`。放进 `public/` 的文件始终可公开访问，请只放已确认可以公开的素材。

如果想让个人 Agent 读到某段原话，在 Markdown 开头的字段里加 `agentQuote`，从公开正文复制 10 至 220 字的纯文本。找不到对应原文时构建会停下。修订已发布的内容时填写 `updatedAt`，读过旧版的 Agent 才能按更新时间看到这次修改。工作台发布的文章和视频会自动选用 10 至 220 字的完整首段，超出范围时只用简介。

### 导入视频

本机安装 FFmpeg 和 ffprobe 后，在项目根目录指明一条可公开的成片和标题。简介和网址末段可以省略。

```bash
npm run add:video -- "公开成片.mov" "视频标题" "一句话简介" "video-slug"
npm run build
npm run preview
```

支持 MP4、MOV、M4V。脚本只处理指定文件，生成可在手机上直接播放的 MP4、封面图和带有时长与画幅的 Markdown，分别放在 `public/videos/`、`public/posters/`、`src/content/videos/`。如有同名文件，导入会停止。用 `/videos/` 预览，点封面即可播放，点标题进入详情。这个命令只写本地文件，不会部署，也不会向访客开放上传视频的权限。

也可以手动添加视频 Markdown。标记为 `demo: true` 的海报示例保留在源码中，不生成公开详情页。

## 单独验收个人 Agent 阅读

公开 HTTPS 站点提供“复制持续查新指令”。选定目标和阅读范围后，在个人助手里确认任务与频率。网站不会替助手创建任务。局域网演示可以粘贴摘录，也能在站内开启伙伴提醒。

运行 `npm run test:discovery` 验收手机标语、介绍预览、提醒、A2A 检索、主持人邀请和双方确认。若另有本机模型，可运行 `npm run test:discovery:model` 用两段虚构经历检查引用和人工确认。

运行 `npm run test:browser -- --week-only`，用临时数据库核对匿名阅读、私密计划、公开结果、找回入口和定向介绍。另加 `--local-reader` 会让本机模型按手机实际生成的指令阅读虚构材料，核对摘录和链接。需要本机已配置模型和测试浏览器。正式部署前再用目标 Agent 做一次验证。局域网版给出摘录和相对路径，不要求外部工具连接内网。

## 和社区 AI 聊项目

`/talk/` 是体验版。修改 `server/interview.mjs` 里的 `rounds` 可以更换每轮的方向、提纲标题与备用问题。每轮模型只选择一段访客原话和一个追问方向。服务器核对选项后，按 `questions` 中的问法生成问题。选择无效或模型不可用时，当前轮次和回看记录都标为「预设问题」。提纲保留访客原文，模型只可从较长的项目材料中挑选原句。顺序和轮数都跟着这个列表走。当前三轮只帮访客整理想法，不代表主持人的筛选标准。修改后重启服务。

- 在项目根目录准备 `.env.talk.local`，字段见 `deploy/.env.talk.example`。它只由服务进程读取，不能放进 `public/` 或 `dist/`。
- 本机模型使用 `llama-server`。将 `JOEY_GGUF` 指向站点目录外的 GGUF 文件，必要时用 `JOEY_LLAMA_BIN` 指向可执行文件。当前本地版测试使用 [Qwen3-4B-Instruct-2507 的 Q4_K_M 量化版](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF)。首次提问时加载，空闲三分钟后释放。没有模型、超时或返回格式不符时，界面明确标示预设引导。
- `JOEY_BOOKING_URL` 只填[Google 日历的预约页分享链接](https://support.google.com/calendar/answer/10733297?hl=zh-Hans)或[飞书一对一预约链接](https://www.feishu.cn/hc/zh-CN/articles/707483949802-在日历中使用一对一预约功能)。可约时段与冲突由日历管理。访客聊完后自行前往日历确认。链接可能被转发，不能用它做身份审核。链接留空时不开放预约，站内也不会生成模拟时段。
- PDF、PPTX、DOCX、Markdown 和 TXT 文件在浏览器内提取文字。单个文件不超过 10 MB，文档最多 100 页或幻灯片，不做图片 OCR。提交前可以删改，最多发送 10,000 个字符。确认发送的文字和逐轮回答只在服务器内存暂存，当前页签持有随机会话凭据。对话两小时过期，服务重启或访客主动结束也会清空。
- 访客可以只下载提纲。只有明确确认后，才会将编辑后的提纲、称呼和邮箱写入站点外的私有目录，附带编号和时间。收件箱在服务启动、每小时和读取时清理超过 30 天的记录。使用服务账号在项目根目录运行 `npm run inbox` 查看清单，`npm run inbox -- <编号>` 查看单份提纲。提交与预约相互独立，不发送邮件，不代表会议已确认。

### 用自己的 AI 写介绍和回答

在 `/talk/` 点「复制给我的 AI」，发到平时聊得多的 AI 对话里。提示词先介绍社区和交流目的，再请 AI 挑一件聊过的事来介绍访客。访客核对后把回答粘回网站，点发送才会开始对话。每一轮都能重新复制当前问题，也可以自己写。复制失败时可直接选中文字。

普通提示词不含授权、附件、草稿或完整对话。当前问题有时会引用访客的原话。网站不能读取外部 AI 的记忆，回答取决于对方能看到的记录。修改提示词请编辑 `src/utils/talk-prompts.mjs`。

### 让创业者自己的 Agent 代聊

创业者从 `/talk/#agent` 开始，或在某轮问题下点「让 Agent 代聊」，把指令私发给能访问本站并发送 HTTP 请求的 Agent。完整对接说明见 [public/agent.md](public/agent.md)。本站的项目初聊独立于[锦秋基金的 BP 投递渠道](https://www.jinqiucapital.com/agent)，不会自动转交材料。

- 主会话凭据留在当前标签页。`POST /api/talk/pair` 创建的代聊凭据只用于 `POST /api/talk/agent`，最长有效 15 分钟，且不晚于本次对话结束时间。请勿将指令发到群里。代聊方只能介绍项目、回答当前问题，不能读取会话、留联系方式、提交提纲或获取预约链接。
- 交接正在进行的对话时，原标签页向 `POST /api/talk/pair` 发送主会话凭据和当前轮次 `index`。代聊指令带上当前问题和轮次。Agent 直接回答这一问，不能重发介绍或改写先前的回答。
- 创业者在原标签页看进度。选择自己接手后，旧授权立即失效。Agent 聊完后回到原页核对、编辑并决定是否提交。对话最多保留两小时，确认留下的材料在私有收件箱保留 30 天。
- 本地 `127.0.0.1` 只供同一台电脑测试。手机与外部 Agent 需要能共同访问的 HTTPS 地址和正常运行的同源 API。如果 Agent 不能联网，可以回到原页接手，用「复制给我的 AI」逐轮交流。

## 检查与交付

```bash
npm run check
npm test
npm run build
node deploy/check-resources.mjs dist
npm run docs
npm run release
npm run test:release
```

如果要连同方案、运营手册、部署说明和源码一起交接，运行 `npm run bundle`。这个命令重新生成文档和部署包，验收通过后写入 `release/jinqiu-lab-kit.zip`。只把其中 `runtime/` 的两份文件交给服务器部署人员。

发布包与 SHA-256 校验文件在 `release/`。当前文件名记录在 `release/current.txt`。运行包包含网站、服务端、运行依赖、部署示例和两份运营手册，不含本地会话、模型、密钥、测试库或完整社区方案。测试在临时目录解包后用模拟 HTTPS 来源、回环网络、独立密钥和测试材料验证，未连接生产主机。

阅读版由 `docs/community.md`、`docs/operator.md`、`docs/operations.md`、`deploy/DEPLOY.md` 构建。可运行 `npm run test:guides` 检查离线阅读和试算。如果本机已配置模型，可用 `npm run test:screen` 在独立的临时数据库里验收 AI 追问、人工选人、回访和一对一。

运行 `npm run test:browser` 检查从提问、报名到约谈的操作，`npm run test:layout` 覆盖页面、搜索与本地链接。两项浏览器测试默认使用已安装的 Chrome，加 `-- --webkit` 切至匹配版本的 Playwright WebKit。隔离测试使用临时目录，只处理虚构样本。手机模拟涉及浏览器内核和屏幕宽度，实际设备请另行确认。已安装 Nginx 与 OpenSSL 的机器可以运行 `npm run test:https` 或 `npm run test:https -- --webkit`，通过回环地址、临时证书和独立数据复验实际部署包。另用 `npm run test:https -- --discovery-only` 复验线上版发现伙伴流程、介绍权限和试读面板隔离。

`./deploy/deploy.sh` 默认只在本地打包。显式的 `--upload` 才会按 `deploy/.env.deploy` 发送压缩包和校验文件，不删除远端数据，也不启用站点。实际部署前请先读[部署指南](deploy/DEPLOY.md)。生产环境不要使用 `npm run phone` 或预览参数。
