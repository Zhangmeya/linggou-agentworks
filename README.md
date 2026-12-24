# 灵构智能灵工平台 · AgentWorks

按 [Pixso「灵构智能」](https://pixso.cn/app/design/HnaNEEE_tz23moTGyDksZw?file_type=10&icon_type=1&page-id=0%3A1) 的 22 个画板状态实现，覆盖项目、招募、任务执行、交付、验收和模拟结算。右上企业名称和左下个人菜单都可切换「协作概览」和「交付趋势」。

## 公司内网协作 · v0.3.2

在公司内网打开 [灵构智能灵工平台](http://10.100.30.113/)。管理员在「企业设置 → 成员与权限」新增成员、选择角色、保存并生成邀请。零工通过「零工库 → 邀请零工」加入。邀请链接只发给本人，首次激活后可直接从首页登录。当前内测入口使用 HTTP，传输未加密，只使用内测专用密码与非敏感数据。

[同事使用说明](releases/灵构智能灵工平台-v0.3.2-内网使用说明.txt) · [部署与验收记录](docs/内网部署与交接.md) · [v0.3.2 逐页对照](releases/灵构智能灵工平台-v0.3.2-内测验收/逐页对照.html)

## 本机离线版 · v0.3.0

需要单机使用时请选择 `releases` 目录中与系统和架构相符的原始压缩包。Windows x64 版解压后双击 `AgentWorks/体验样例.cmd` 可查看示例，双击 `AgentWorks/启动灵构智能.cmd` 可设置管理员密码并使用独立工作区。Linux x64、ARM64 版解压后在 `agentworks` 中执行 `./agentworks.sh`。各包自带预构建网页、本机服务和对应系统的运行时。

[离线版使用与验收](docs/离线版使用与验收.md) · [Windows x64](releases/灵构智能灵工平台-离线版-v0.3.0-Windows-x64.zip) · [Linux x64](releases/灵构智能灵工平台-离线版-v0.3.0-Linux-x64.tar.gz) · [Linux ARM64](releases/灵构智能灵工平台-离线版-v0.3.0-Linux-arm64.tar.gz)

每台电脑独立保存数据。邀请只在同一台电脑上使用。管理员可从左下角菜单备份，通过包内的数据管理工具恢复。离线版、源码目录的演示和服务器内测使用独立的数据目录。

## 源码目录和服务器入口

| 使用方式 | 如何开始 | 数据与权限 |
| --- | --- | --- |
| 本机查看 | 双击 `启动灵构智能.cmd`，访问 [本机演示](http://127.0.0.1:5186/) | `.data` 中的本机样例数据，无登录。请仅在可信个人电脑使用 |
| 本机内测 | 双击 `启动内测工作区.cmd`，首次按提示设置管理员 `admin` 的密码，再访问 [内测登录](http://127.0.0.1:5190/) | `.trial` 中的独立空白业务库。首次初始化后重复运行会保留数据 |
| 企业服务器 | 按 [Linux 部署说明](deploy/README.md) 选择 x64 或 ARM64 部署包，先执行包内自检 | 包内自带运行时。通过企业网络的独立 HTTPS 域名访问，使用受控持久目录 |

从源码目录启动 Windows 版时，请使用 Node.js 24，运行时需保留服务终端。重启时重新打开对应启动脚本。通过浏览器访问服务地址，单独打开 `dist/index.html` 无法访问业务数据。停止服务可按 `Ctrl+C`。开发机源码首次构建需要联网安装依赖。

[Pixso 逐页清单](docs/Pixso逐页核对.md) · [v0.2.0 内测验收记录](docs/内测验收报告.md) · [离线对照页](releases/灵构智能灵工平台-v0.2.0-内测验收/逐页对照.html)

## 服务器内测管理员

首个账号没有默认密码。密码长度为 12 至 128 位，至少 5 种不同字符。需要指定企业、管理员名称和登录名时，在第一次启动脚本前运行以下命令，按提示设置密码。系统已经初始化时不再执行 `init`。

```powershell
node runtime/manage.mjs init --company "企业名称" --name "管理员姓名" --username admin
node runtime/manage.mjs verify
node runtime/trial.mjs
```

默认预置交付组、任务角色、检查点模板、技能标签和 100 万元模拟余额。项目、任务、账目和零工资料为空。演练时可向 `init` 添加 `--samples`，请使用独立的新目录。自定义试用目录时请为每条管理命令指定同一个 `--data`，并在启动服务时设置 `AGENTWORKS_DATA`。

| 账号 | 主要操作 |
| --- | --- |
| 企业管理员 | 创建成员、分配角色、生成邀请、停用或启用账号、查看操作记录、维护企业配置和模拟资金 |
| 项目负责人 | 管理本企业项目、任务、零工、技能、角色和模板。审核报名、指派执行人、确认检查点、验收、处理争议 |
| 财务专员 | 查看模拟账目及待结算任务，核对收款人和金额、确认模拟付款、导出和登记发票 |
| 零工 | 维护自己的资料与作品、查看本人报名或已指派的任务、打卡、提交日志和交付物、发起争议 |

1. 管理员在「成员与权限」添加项目负责人和财务专员，再于「账号管理」为每个人生成一次性链接。成员通过链接设置账号和密码。链接 72 小时内有效，可撤销。
2. 项目负责人新建项目、添加里程碑，发布任务或保存草稿。发布时选择任务角色、人数、单人预算和交付检查点。
3. 在任务详情生成报名链接。新零工可以直接注册，已有零工可以登录后报名。不同角色同时演练时请使用独立浏览器会话。回环地址仅限本机。跨设备请从服务器入口生成邀请，当前公司内网的 HTTP 入口仅用于非敏感测试，正式使用应配置受信任的 HTTPS。
4. 企业审核作品并指派。人数到齐后开始执行，零工打卡并通过工作日志上传阶段成果，负责人逐个确认检查点。
5. 零工提交验收。退回时最后一项检查点重开，验收通过后进入待付款。财务确认模拟付款并登记发票。管理员可核对操作记录和导出的金额。

## 业务规则和边界

- 待审核按报名人次统计，同一任务可以有多个报名人。本机演示库初始有 3 份报名，分布于 2 个任务。工作台每次展示两条优先事项，完整记录可点「查看全部」。
- 预算是上限。预计费用按单人预算乘人数计算，均分时取整到分。任务模式用于分类，当前按整项任务的单人预算结算，不会再乘天数或件数。项目预计总成本包含已结算费用和未结算的预计费用。
- 托管资金是执行中、验收中及待付款任务的预计费用合计。待结算只计待付款任务。模拟付款完成时扣减余额。归档不会冲销已发生的付款或隐藏待结算金额。
- 项目进度对未归档的已发布任务和里程碑按项等权计算。任务按发布、指派、检查点、验收和结算推进。未处理争议会暂停该任务的验收通过和结算。
- 检查点模板会在选用时复制到任务，计划日期按任务周期和百分比计算。后续修改模板不会改动已发布任务中的检查点。已确认的检查点受到保护。
- [AI 对话](http://127.0.0.1:5186/#/chat) 使用本机规则检索。可以试问“找北京的文案策划”“哪些任务已逾期”“有几个任务待付款”，也可输入完整任务或项目名称。智能体和模型配置可控制本机问答的启停。

- 一套部署对应一家企业、一个应用进程和一份本地 SQLite 数据库。项目负责人共享本企业业务，用户分组用于分类。不同企业应独立部署。
- 内测邀请一次有效，重新生成成员邀请会撤销上一份。登录最长 8 小时，空闲 1 小时失效。主动退出会清除当前浏览器同源标签中的临时任务输入。跨会话继续编辑请先保存草稿。
- 多人写入按工作区版本校验。别人先行保存时需要核对最新数据。通知已读、工作台偏好和历史问答按账号保存。在响应丢失时，浏览器对业务命令用同一操作编号自动重试一次，服务保留 24 小时的处理回执。
- 外部支付、开票、实名、消息和大模型服务未接入。模型和 API 仅登记说明。不得录入真实密钥。受邀内测使用非敏感测试资料。
- 附件随业务库保存。单文件上限 50 MiB，每组最多 20 个，角色头像不超过 2 MiB，内测库总额 10 GiB。取消编辑不会立即清除已上传文件。清理前先执行 `prune` 查看候选数量和大小。

## 备份和恢复

内测版通过管理命令在线备份。目标文件必须是新文件。备份时清除副本中的会话和未使用邀请，源库继续服务。备份请保存在独立受控介质。恢复只允许写入新目录，正式切换前核对附件、记录数和登录状态。

```powershell
node runtime/manage.mjs backup D:\AgentWorksBackups\trial-01.sqlite
node runtime/manage.mjs restore D:\AgentWorksBackups\trial-01.sqlite --data .local\restored-01
node runtime/manage.mjs verify --data .local\restored-01
```

本机演示在服务停止后备份整个 `.data` 目录。演示库和内测库不能混用，首次打开旧版演示库会补充表结构，不重置原有业务数据。

## 离线包构建与复查

开发机完成 `npm ci` 后执行下面的命令。`build:offline` 将制品写入 `test-results/offline-build`，保留已运行的演示目录。打包时读取 `test-results/node-runtime` 中的已校验 Node.js 运行时，缺少缓存时会从 Node.js 官方发行目录获取。使用者无需联网安装。

```powershell
npm run check
npm run build:offline
npm run package:offline
npm run check:offline-package
npm run check:offline
```

`check:offline-package` 在临时目录核对三份归档，使用匹配宿主架构的内置运行时验证启动和恢复。浏览器测试可通过 `AW_OFFLINE_PACKAGE` 指向已解压且包含 `bin` 的文件夹。设置 `AW_TEST_OFFLINE=1` 后，`check:pages`、`check:operations`、`check:trial`、`check:touch`、`check:recovery` 和 `check:boundaries` 使用独立离线服务。`AW_ENGINE` 可选 `chromium`、`edge`、`firefox` 和 `webkit`。对应浏览器须在开发机上可用。

## 开发与验证

源码分为 `src` 和 `public` 的前端、`domain` 的业务规则、`server` 的登录与存储，以及 `tests`、`scripts`、`deploy` 的验收和发布工具。`npm run dev` 提供 5187 开发入口并代理到本机演示后端。避免与已运行的服务争用端口和数据库。

```powershell
npm ci
npm run check
npm run build
npm run check:build
npx playwright install chromium
npm run check:browser
npm run check:accessibility
npm run check:audit-pages
npm run check:readiness
npm run package:linux
npm run check:linux
```

- `check:browser` 使用独立工作区和浏览器上下文，测试画板流程、业务页面、四角色内测、HTTPS、断网重连、触屏操作、长文本和金额边界。HTTPS 用例需 `openssl`。指定本机 Chromium 时将 `AW_BROWSER` 设为浏览器可执行文件路径。
- 可用 `AW_ENGINE=edge`、`firefox` 或 `webkit` 配合 `npm run check:flows` 复测其他浏览器。Microsoft Edge 使用本机安装，其他引擎由 Playwright 安装。WebKit 模拟不替代真机 Safari 验收。
- `check:accessibility` 检查键盘操作和主要页面，`check:audit-pages` 对截图流程进行可访问性扫描。`check:readiness` 使用本机回环和独立样例库检查并发读写、50 MiB 附件及测试进程异常退出后重试。
- Linux 包仅包含预构建资源、内测运行入口、管理工具、目标架构运行时、配置、校验清单和许可证。首次打包需要 `tar`、`curl` 并下载固定版本 Node.js，缓存位于 `test-results/node-runtime`。`check:linux` 检查归档并用构建机 Node.js 运行解压后的入口。目标机还需执行 `sh agentworks.sh doctor`。
- 对照页使用本机经浏览器采集的 `test-results/pixso` 画板 PNG 和尺寸记录。它们与测试数据不随源码和 Linux 部署包发布。备齐画板后执行以下命令可重建离线对照页，移动页面时保留同级 `screens` 文件夹。

```powershell
$env:AW_SIZES='design,1500x920,1497x840,1280x720,1024x768,390x844,360x780,320x640'
npm run check:flows
npm run review
npm run check:review
```
