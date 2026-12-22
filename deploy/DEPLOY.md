# 锦秋Lab 上线与恢复

包内带有编译好的页面、Node 服务和运行依赖。准备一台安装了 **Node.js 22.16 或更新版本**的主机、一个 HTTPS 域名和持久化磁盘。交付时在 Node 22.23.2 上测试。不要把整个目录当作 Web 根目录，也不要只上传 dist。网站采用单个 Node 进程和本地 SQLite，暂不支持多实例或无状态托管。

## 一台主机，三个位置

- **程序**放在 `/opt/jinqiu-lab/current`，指向一个只读版本目录。每个版本单独解包。
- **数据**放在 `/var/lib/jinqiu-lab/data`，服务账号可读写，保存 SQLite、上传的视频、管理员密钥摘要和来信。不要挂到公开路径。
- **配置**放在 `/etc/jinqiu-lab/site.env`。备份放在独立的私有存储。演示与正式环境分别用自己的目录，勿混用。

以下命令以已有 Nginx、systemd、独立服务账号 `jqlab` 的 Linux 主机为例。先准备好服务器、域名、证书和适用的站点信息。预览和打包不需要这些资源。其他系统也可直接用 Node 运行。

## 检查包并解压

把压缩包和旁边的 `.sha256` 文件放到同一个空目录。把下面的文件名换成实际名称。以下命令由有权限的部署人员执行。

```bash
artifact=jinqiu-lab-实际编号.tar.gz
sha256sum -c "$artifact.sha256"
version="/opt/jinqiu-lab/${artifact%.tar.gz}"
install -d -m 0755 /opt/jinqiu-lab
mkdir -m 0755 "$version"
tar -xzf "$artifact" --strip-components=1 -C "$version"
ln -s "$version" /opt/jinqiu-lab/current
cd /opt/jinqiu-lab/current
node -v
```

这是首次安装的做法。版本目录已存在时停止，避免覆盖。包内已带依赖，无需 npm install 或联网下载。需要先看页面时，只在本机空目录解压后执行 `JOEY_DATA_DIR="$(mktemp -d)" node server/index.mjs --preview`。不要把预览模式接入公网反代。

## 设置站点和管理员

```bash
install -d -m 0700 -o jqlab -g jqlab /var/lib/jinqiu-lab
install -d -m 0750 -o root -g jqlab /etc/jinqiu-lab
install -m 0640 -o root -g jqlab deploy/site.env.example /etc/jinqiu-lab/site.env
```

首次安装后编辑 `site.env`。将 `PUBLIC_SITE_URL` 改成真实 HTTPS 来源地址，例如 `https://lab.example.org`，末尾不要加斜杠。网页、分享链接、RSS、站点地图和 Agent Card 将使用同一域名。用独立的主机名，站点部署在根路径。若改了数据路径，同时调整 systemd 的 `ReadWritePaths`。

以下命令在安全终端中运行。密钥只显示一次，存入密码管理器，不要放进聊天、脚本或日志。服务器上只存摘要。

```bash
sudo -u jqlab /usr/bin/node --env-file=/etc/jinqiu-lab/site.env server/admin-key.mjs
```

轮换时在末尾加 `--rotate`。旧管理登录会失效。常规更新无须重新生成。管理员会话最长八小时，服务重启后需重新登录。

## 启动和接入 HTTPS

先核对 `command -v node` 与 service 文件中的路径。把 `deploy/nginx.conf.example` 复制为专属虚拟主机配置，将所有示例域名和证书路径改成实际值。首次启用前核对已有站点配置，不要覆盖无关文件。

```bash
install -m 0644 deploy/jinqiu-lab.service /etc/systemd/system/jinqiu-lab.service
systemctl daemon-reload
systemctl enable --now jinqiu-lab
systemctl status jinqiu-lab
nginx -t && systemctl reload nginx
```

不使用 systemd 时，由服务账号在程序目录运行下列命令，进程管理器只启一个实例。

```bash
node --env-file=/etc/jinqiu-lab/site.env server/index.mjs --site
```

Node 只监听 `127.0.0.1:4379`。所有路径都由同一反代转发，尤其是 `/.well-known/agent-card.json`、`/api/a2a` 和视频的 Range 请求。代理要覆盖 X-Real-IP，直连开发时将 `JOEY_TRUST_PROXY` 设为 0。不要记录 Cookie、授权头或正文。不要在代理层缓存 API 和私有页面。

## 开放前从外网验收

把变量换成正式来源地址。前三个接口应分别返回公开问题、当前站点的 Agent Card 和对话状态，最后一个未登录请求应返回 401。

```bash
origin=https://lab.example.org
curl -fsS "$origin/api/lab/board"
curl -fsS "$origin/.well-known/agent-card.json"
curl -fsS "$origin/api/talk/status"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/api/lab/admin/desk"
```

从未登录的浏览器查看 `/llms.txt`、`/skills/jinqiu-lab-reader/SKILL.md` 和 `/api/lab/briefing?topic=film`，核对来源域名与原文链接。正式站只对无凭据的公开简报 GET 和 HEAD 允许跨域读取。成员资料、申请和管理台继续限制访问。技能需要联网且能读 Markdown 的个人助手。单纯复制手机摘录不依赖外部工具联网。

用两个独立的手机浏览器提交测试回应。在 `/desk/` 审核、介绍两人、分别确认、私聊、约回访、写结果。另用无痕窗口核查待审内容与私下申请不可见。用一条测试视频验证上传、播放和拖动。正式开放前撤回测试内容，核对首页与分享卡片、署名、规则、投诉渠道、运营主体和适用的备案信息。建议用真实网络、目标 Agent 客户端和手机再走一次授权与撤销。

## 可选服务

- **模型。** 预设三轮可以直接运行。若要现场生成追问，另行安装 llama-server，配置 `JOEY_LLAMA_BIN` 与 `JOEY_GGUF` 的绝对路径，放在服务账号可读的非公开位置。模型未打包。用虚构材料实测一轮，状态页只说明配置。
- **会后一对一。** 推荐只填 `LAB_BOOKING_URL`，保持 `JOEY_BOOKING_URL` 为空。前者只在会后受邀人接受邀请后展示。可以填 [Google 日历](https://support.google.com/calendar/answer/10733297?hl=zh-Hans)或[飞书日历](https://www.feishu.cn/hc/zh-CN/articles/707483949802-在日历中使用一对一预约功能)的 HTTPS 预约链接。日历处理时段和冲突，站内不读取日程，不识别预约是否完成。两项都留空时，对方填写方便的时间，由主持人回复安排。
- **向初聊访客开放日历。** 只有希望完成普通 AI 初聊的访客也能预约时，才填 `JOEY_BOOKING_URL`。没有单独的会后链接时，受邀人接受后也可使用这条链接。任何站外链接都可能被转发，建议单独限定可约的时段。
- **邮件。** 填 `SMTP_HOST`、`SMTP_PORT`、`SMTP_FROM` 和需要的服务账号。465 用 TLS，587 用 STARTTLS。默认仅站内提醒。开启后先用自己控制的测试邮箱做验证码、通知与退订验收。邮件通知不附成员原文。
- **改站名或内容。** 站点地址由环境变量决定。署名、备案、首期题目和页面内容在源码中修改并重新打包。首期问题只在空库首次运行时写入，已有库请到工作台编辑运营内容。

## 每月见面怎样接入外部渠道

不填任何额外配置也能发起活动、人工审阅、站内通知、跟进一对一和导出各期人数。若需要群入口，先用工作台的“运营 → 通知与群”设置本期二维码或飞书群分享链接。入口只给确认席位的人，不需要机器人。新活动可以从工作台直接发布，无须重新打包。北京时间按自然月限制一场。

**外部接口默认关闭。** 本地开发、预览、局域网演示不调用群机器人或表格接口。下面是正式站的可选配置。所有密钥、链接、应用和群标识只写入受限的服务器环境文件。不要把它们填进公开介绍、前端代码或交付包里的示例文件。变更后重启服务，重新登录。对外启用前，用自己管理的测试群、测试表和模拟资料走一遍。

**群通知需要人工确认。** 机器人面对指定的整个群，和站内逐人通知的接收范围分开。先预览群名称、正文和本站链接，再点击确认。所有目标显示名称限 1 到 32 个字，请用便于核对的名称，不填密钥。改群时同时修改显示名称。平台返回成功后请在客户端核对。断网、超时、进程重启时如回执不明，先查平台，系统不会自动重发。

### 飞书群

已有群按[飞书自定义机器人说明](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot?lang=zh-CN)设置 `LAB_FEISHU_WEBHOOK` 和 `LAB_FEISHU_TARGET`。使用签名校验时填 `LAB_FEISHU_SIGN`。如另设关键词或来源 IP 限制，请使测试正文和生产出口符合要求。不要把机器人地址用作参加者的入群链接。

如需从工作台新建内部筹备群，再给飞书自建应用开启机器人，配置 `LAB_FEISHU_APP_ID`、`LAB_FEISHU_APP_SECRET` 与 `LAB_FEISHU_OWNER`。群主使用这个应用下的 Open ID。请为应用配置 `im:chat:create` 和 `im:message:send_as_bot`，发布到实际租户并核对可用范围。服务端用[自建应用凭证](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/authentication-management/access-token/tenant_access_token)访问[创建群](https://open.feishu.cn/document/server-docs/group/chat/create)和[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)。只创建当期筹备群，不上传报名名单。

参加者使用另一个可对外开放的群。管理员需要先验证外部成员是否能进入。工作台接收飞书的 HTTPS [群分享链接](https://open.feishu.cn/document/server-docs/group/chat/link)。若涉及外部机器人，请先核对[飞书外部群的限制](https://open.feishu.cn/document/uAjLw4CM/ukzMukzMukzM/develop-robots/add-bot-to-external-group)。取消活动或撤下入口不会解散外部群。

### 飞书多维表格

只同步每场汇总。先给自建应用设置 `LAB_FEISHU_APP_ID`、`LAB_FEISHU_APP_SECRET`，开放 `base:record:create` 和 `base:record:update`，把目标表的编辑权限授予应用。只做表格不需要填群主。按官方[新增记录](https://open.feishu.cn/document/server-docs/docs/bitable-v1/app-table-record/create)和[更新记录](https://open.feishu.cn/document/server-docs/docs/bitable-v1/app-table-record/update)的要求准备目标数据表。

1. 新建一张限制访问的表。文本列命名为“月份”“城市”“主题”“进度”。数字列命名为“报名”“确认席位”“实际到场”“带回结果”“已邀深聊”“已约时间”“已深聊”。请保持列名一致，不要把这些列设成公式列。
2. 配置 `LAB_FEISHU_BASE_TOKEN`、`LAB_FEISHU_TABLE_ID` 和便于核对的 `LAB_FEISHU_TABLE_LABEL`。前两项分别对应目标多维表格的 app_token 和数据表标识。由部署人对照飞书里的真实表名填写显示名称。换表时请一并改名。
3. 进入“运营 → 每月安排”，选择场次，展开“飞书多维表格”。确认开启后新增一行，保存平台返回的记录标识。之后服务约每分钟检查一次，仅在汇总有变化时改写原行。取消或会后 30 天时写入最终状态。停止同步不删除已写入的记录。站点不读取表中其他行。
4. 回执不明时暂停。先查表内是否已有该行，再核对权限、表头和应用出口。首次写入使用固定的请求标识，但重复请求仍需人工核对。修改目标配置后要先停旧同步，再重新确认。备份恢复会暂停原来的外部写入。

### 微信与企业微信

个人微信群使用手动转发和二维码。活动页只展示本期确认过的群入口。工作台可上传最多 1 MB 的 PNG 或 JPEG，二维码须单独导出并核对有效期，别用含其他联系人信息的聊天截图。

已有企业微信内部群按[群机器人说明](https://developer.work.weixin.qq.com/document/path/91770)填 `LAB_WECOM_WEBHOOK`、`LAB_WECOM_TARGET`。客户群另用[客户群进群方式](https://developer.work.weixin.qq.com/document/path/92229)，取到入群二维码后再交给本站展示。

如果需要给一个指定的企业微信客户群准备群发，填 `LAB_WECOM_CORP`、`LAB_WECOM_SECRET`、`LAB_WECOM_SENDER`、`LAB_WECOM_CHAT`、`LAB_WECOM_CUSTOMER_TARGET`。依次对应企业、客户联系应用凭据、负责成员、客户群和显示名。核对应用权限、负责人可见范围、客户群归属和服务器出口。服务端[获取凭据](https://developer.work.weixin.qq.com/document/path/91039)后创建[客户群群发任务](https://developer.work.weixin.qq.com/document/path/92135)。工作台显示“待企业微信成员确认”，负责人还要在客户端确认。站点不代替他操作，不把任务受理统计成送达。

### 开放报名前演练

用空白测试数据走一次。用手机甲报名，电脑确认，用手机乙候补。只有甲可以看到地址和群入口。检查发往测试群的链接不能显示地址。核对站内通知、拒绝、退订、过期群码和撤回后的状态。会后确认本人同意之前，不能给他安排深聊。对群内宣传、活动场地、资料处理和对外展示内容，请由实际运营方核对适用要求。

## 备份、恢复和换版本

备份包含个人资料和私聊。先准备加密、未公开、只有服务账号可访问的独立存储。建议每天备份，首期按七天安排轮换，每周在隔离的另一台机器上试一次恢复。**定时任务默认关闭，程序不会自动删除旧备份。** 由部署负责人选择下方的定时或手动方式。

### 可选的每日备份与恢复核验

单机 Linux 可用包内的 systemd 模板。先在服务器核对 Node 路径、服务账号、`JOEY_DATA_DIR` 和备份盘挂载位置。示例使用 `/srv/jinqiu-backups`，放在程序、数据和收件箱目录之外。若改路径，同时改备份服务的 `RequiresMountsFor`、`ExecStart` 和 `ReadWritePaths`。服务不负责加密或上传，请先按主机的存储方案落实。

以下命令由部署人员在程序目录运行。确认挂载后先手动试一次，成功再启用定时器。

```bash
install -d -m 0700 -o jqlab -g jqlab /srv/jinqiu-backups
install -m 0644 deploy/jinqiu-lab-backup.service deploy/jinqiu-lab-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/jinqiu-lab-backup.service /etc/systemd/system/jinqiu-lab-backup.timer
systemctl start jinqiu-lab-backup.service
journalctl -u jinqiu-lab-backup.service -n 15 --no-pager
```

看见“备份和恢复核验通过”和新目录名后再执行以下命令。定时器按服务器当地时间每天 03:30 触发。停机错过的那次会在定时器恢复后补跑，详见 [systemd 定时器说明](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)。

```bash
systemctl enable --now jinqiu-lab-backup.timer
systemctl list-timers jinqiu-lab-backup.timer
```

每次运行会新建一份完整快照，在独立临时目录试恢复，核对文件摘要、SQLite 完整性、外键和已发布视频。只清理本次演练的临时目录。核验通过后才把快照改名为 `jinqiu-时间戳-随机编号`，时间戳采用 UTC。核验过程不切换线上目录，也不启动恢复出的服务。同机试恢复无法检验异机权限、存储故障或登录流程，需要另行演练。

**日常检查**　分别看最近一次执行、最近一次成功及剩余空间。若新一次失败，不能用上次成功记录代替。可在主机监控里设置“超过 26 小时无成功记录”和低磁盘余量告警。

```bash
systemctl show jinqiu-lab-backup.service -p Result -p ExecMainStatus -p ExecMainExitTimestamp
journalctl -u jinqiu-lab-backup.service --grep='备份和恢复核验通过' -n 1 --no-pager
df -h /srv/jinqiu-backups
du -sh /srv/jinqiu-backups
```

按实际视频和来信增长估算容量。除了保留的快照，还需为下一份全量备份和一次临时恢复预留空间。建议在独立存储上设配额，由负责人定期核对历史版本，确认新备份可在异机恢复后，再按保留期轮换。空间不足时，可先执行 `systemctl disable --now jinqiu-lab-backup.timer` 暂停后续任务，处理容量后再启用。不要把中断残留的 `.partial-*` 或 `.restore-check-*` 当作可用快照。

### 手动备份及异机恢复

下列命令在程序目录由服务账号执行。目标必须是站点外不存在的新目录。备份用 SQLite 在线副本，随后复制已发布的 MP4 和保留期内的来信。为了使三者一致，迁移前先暂停写入，等上传完成再备份。

```bash
snap="/srv/jinqiu-backups/$(date +%Y%m%d-%H%M%S)"
node --env-file=/etc/jinqiu-lab/site.env server/snapshot.mjs backup "$snap"
```

异机恢复时，先把选定的完整快照放到受控的私有存储，在另一台主机的同版程序目录执行。把 `snap` 改为实际路径，定时和手动生成的快照都适用。

```bash
snap="/srv/jinqiu-backups/已核验的快照目录名"
node server/snapshot.mjs verify "$snap"
node server/snapshot.mjs restore "$snap" /var/lib/jinqiu-lab/restored
```

示例恢复目录与原数据目录并列，服务账号要有在父目录中创建子目录的权限。校验或复制中断留下的 `.partial-*` 目录不能用于恢复。

恢复后把 `JOEY_DATA_DIR` 指向新目录，清空旧 `JOEY_INBOX` 覆盖值，核对写权限和 systemd 设置，重新生成管理密钥。备份不带管理密钥、Agent 授权、临时 AI 会话或模型。成员登录与找回码摘要保留到快照时点。先在隔离环境关闭发信和全部外部渠道，核对备份以后发生的注销、删除、退订和撤权，再开放访问。旧数据先保留到新站验收完毕。

升级前完成备份和校验。把新包解压到新版本目录，停服切换 `current` 符号链接，再启动并复验。若程序启动失败，切回原版本。遇到数据库版本不兼容，使用升级前的备份恢复到另一个新目录，勿用旧程序覆盖新库。
