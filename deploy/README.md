# 灵构智能灵工平台 · Linux 内测部署

本包为 @@VERSION@@，目标系统为 Linux @@ARCH@@（@@MACHINE@@）。内含 Node.js @@NODE@@、网页静态资源、已构建的内测服务、数据管理命令和配置示例，可离线运行。不要与其他架构或版本的文件混用。

适用于一家公司、小规模受邀用户、单机单进程和本地持久磁盘。企业之间请分开域名、端口、服务账号和数据目录。数据库含账号摘要、业务数据和附件，应限制目录访问和备份权限。请使用可用于内测的非敏感资料。

## 一、先校验环境

在目标机运行 `uname -m`、`uname -r`、`getconf GNU_LIBC_VERSION`。按 [Node.js 24 运行平台要求](https://github.com/nodejs/node/blob/v24.x/BUILDING.md#platform-list) 核查内核 4.18 以上、glibc 2.28 以上及支持 GLIBCXX_3.4.25 的 libstdc++。麒麟等发行版以实测库版本和 CPU 架构为准。musl、32 位和其他架构需要另备运行环境。建议为进程预留至少 2 GiB 可用内存，磁盘容量须覆盖业务库、WAL、上传文件和备份。

将压缩包和同版本的 SHA256SUMS.txt 放到同一目录。下面示例按首次部署编写，部署目录不存在时执行。若已有服务，请先读升级一节。

```sh
pkg='灵构智能灵工平台-内测版-@@VERSION@@-Linux-@@ARCH@@.tar.gz'
sums='灵构智能灵工平台-内测版-@@VERSION@@-Linux-SHA256SUMS.txt'
grep -F "  $pkg" "$sums" | sha256sum -c - || exit 1
test ! -e /opt/agentworks || exit 1
sudo tar -xzf "$pkg" -C /opt
cd /opt/agentworks || exit 1
sh agentworks.sh doctor
```

自检逐项检查包内文件、架构、运行时和内存 SQLite。若提示动态库缺失或架构不一致，停止部署并确认主机。不要替换操作系统的 glibc。

## 二、创建企业与首个账号

按现场规范准备低权限系统用户 `agentworks`。以下命令使用 sudo 和 systemd。包内程序由管理员维护，应用用户只需读和执行权限。将企业、姓名、登录账号改成现场实际值。管理员初始密码在交互终端输入两次，输入不回显，要求 12 至 128 位，包含至少 5 种不同字符。没有预置通用密码。

```sh
id agentworks >/dev/null 2>&1 || sudo useradd --system --user-group --no-create-home --shell /sbin/nologin agentworks
sudo install -d -m 0700 -o agentworks -g agentworks /var/lib/agentworks /var/backups/agentworks
sudo -u agentworks sh /opt/agentworks/agentworks.sh init --data /var/lib/agentworks --company "示例企业" --name "管理员姓名" --username admin
sudo -u agentworks sh /opt/agentworks/agentworks.sh verify --data /var/lib/agentworks
```

默认初始化空白业务库，预置角色、技能、模板、交付组和 100 万元模拟余额。若只做流程演练，可在另一新目录的 `init` 命令后加 `--samples`，样例零工没有可登录账号。已有数据库不会被初始化覆盖。请分别保存账号和密码，避免写入脚本或服务环境文件。

## 三、启动与跨设备访问

只在本机检查时，可执行以下命令，访问 [本机入口](http://127.0.0.1:5190/)。切换为系统服务前先结束前台进程。

```sh
sudo -u agentworks env AGENTWORKS_DATA=/var/lib/agentworks sh /opt/agentworks/agentworks.sh start
```

跨设备内测请使用企业受控网络，预先配置 DNS、HTTPS 证书及访问范围。保留本机回环监听，由同主机反向代理转发。代理入口使用独立域名根路径，保持浏览器原始 Host 和 Origin，不允许外部客户端访问后端端口。

1. 将 `agentworks.env.example` 内容放入新建的 `/etc/agentworks.env`，把 `AGENTWORKS_ORIGIN` 设为实际 HTTPS 源站，例如 `https://work.example.com`。非默认端口要写入源站地址，不含路径和结尾斜杠。使用默认 HTTPS 端口时省略 `:443`。手工启动需要单独导出同样的环境变量。
2. 参考 `nginx.conf.example` 在现有 Nginx 的 http 范围增加站点，替换域名和证书路径，保留 `proxy_set_header Host $http_host`。按现场 TLS 版本配置。不覆盖已有站点。检查配置通过后重载。
3. 首次安装服务时执行以下命令。示例假设系统支持 systemd 的文件保护选项。修改数据路径时，也要同步更改服务的 `ReadWritePaths` 和所有管理命令中的 `--data`。

```sh
sudo install -m 0644 /opt/agentworks/agentworks.service /etc/systemd/system/agentworks.service
sudo systemctl daemon-reload
sudo systemctl enable --now agentworks
sudo systemctl status agentworks --no-pager
curl -fsS http://127.0.0.1:5190/api/health
curl -fsS http://127.0.0.1:5190/api/ready
sudo nginx -t && sudo systemctl reload nginx
```

健康与就绪接口应返回 `ok=true`、`mode=trial` 和本版版本号。配置外部地址后，回环地址只用于健康和就绪检查。业务访问请使用配置好的 HTTPS 域名。服务拒绝启动时，可执行 `sudo journalctl -u agentworks -n 80 --no-pager` 查看日志，核对端口占用、目录权限、环境与代理配置。

### 在独立内网地址上直接提供 HTTPS

有专用证书时，内测服务也能直接处理 HTTPS。此时不需要额外的反向代理。将下列示例中的地址改为实际地址。证书须包含网址对应的 IP 或域名，私钥单独存放并限定读取权限。证书、私钥、访问地址、监听地址需同时设置。服务在证书过期或名称错误时拒绝启动。

```sh
export AGENTWORKS_ORIGIN=https://10.0.0.10:8443
export AGENTWORKS_BIND=10.0.0.10
export AGENTWORKS_PORT=8443
export AGENTWORKS_TLS_CERT=/etc/agentworks/tls/server.crt
export AGENTWORKS_TLS_KEY=/etc/agentworks/tls/server.key
export AGENTWORKS_DATA=/var/lib/agentworks
sh agentworks.sh start
```

容器内可监听 `0.0.0.0` 并仅映射到指定内网接口。外部网址填写浏览器实际使用的 HTTPS 地址及非默认端口。使用 Nginx 反向代理时请移除 `AGENTWORKS_BIND`、`AGENTWORKS_TLS_CERT`、`AGENTWORKS_TLS_KEY`，应用会回到本机回环地址。

### 可选内网试用入口

默认关闭。确需在未配置信任证书的受控内网试用时，可在上述 HTTPS 直连配置以外设置 `AGENTWORKS_LAN_ORIGIN=http://10.0.0.10` 与 `AGENTWORKS_LAN_PORT=8080`。这个示例要求容器的 8080 端口映射到该内网 IP 的 80 端口。两个入口的主机须是同一个私有 IPv4 地址，登录会话分开，业务数据及邀请共用。该 HTTP 入口仅接受私网客户端，传输未加密，请仅使用测试专用账号和非敏感资料，避免通过反向代理转发给外网。移除这两项和对应端口映射后，仍可使用 HTTPS。

## 四、内测验收

- 管理员进入「成员与权限」创建项目负责人和财务专员，到「账号管理」给成员分别生成一次性邀请。通过企业认可的渠道单独发送。成员在 72 小时内设置登录账号和密码，邀请只使用一次。
- 项目负责人新建项目、发布任务，在任务详情邀请零工报名。零工使用独立浏览器会话注册，上传作品，负责人审核指派。
- 零工打卡、提交工作日志。项目负责人确认检查点，零工提交验收，负责人可退回修改或验收通过。财务专员核对对象和金额后进行模拟结算、导出明细和发票登记。
- 管理员抽查「操作记录」，停用测试账号，确认会话失效。按下一节执行备份和异目录恢复演练。

管理员管理企业设置、权限和模拟余额。项目负责人共享本企业项目、任务及零工资料，能查看交付相关金额。财务专员仅处理模拟账目与发票登记。零工只查看本人资料、报名和分配的任务，未指派前看不到任务附件。成员分组用于业务分类，未提供项目之间的权限隔离。

本地助手按工作区内容进行规则查询。模型和外部 API 仅保存用途说明，付款、充值与发票全部为模拟记录，不会联系银行、支付、税务、大模型或消息服务。附件存入 SQLite，每个文件至多 50 MiB，单组至多 20 个，头像 2 MiB，工作区合计上限 10 GiB。仅做类型和部分格式检查，无外部病毒扫描。请勿录入真实密钥或上传敏感文件。

## 五、备份、恢复和升级

使用单独的备份目录，维护备份访问控制和定期异机备份。不要在服务运行时单独复制 workspace.sqlite。备份含已提交的 WAL 内容及附件，备份副本中会话和未使用邀请失效，当前业务库继续可用。

```sh
cd /opt/agentworks || exit 1
backup="/var/backups/agentworks/aw-$(date +%Y%m%d-%H%M%S).sqlite"
sudo -u agentworks sh agentworks.sh backup "$backup" --data /var/lib/agentworks
sudo -u agentworks sha256sum "$backup"
# 将下列演练目录改为从未使用的目录。异目录验证不会替换运行中的工作区。
restore="/var/lib/agentworks-restore-$(date +%Y%m%d-%H%M%S)"
sudo install -d -m 0700 -o agentworks -g agentworks "$restore"
sudo -u agentworks sh agentworks.sh restore "$backup" --data "$restore"
sudo -u agentworks sh agentworks.sh verify --data "$restore"
```

恢复切换前停服务，保留原目录。将环境和服务写入路径切到已验证的恢复目录，执行 `systemctl daemon-reload` 并启动。复核就绪状态、账号登录、项目数和附件下载后再重新发出需要的邀请。备份本身未加密，应存至受控加密介质。

升级时先暂停写入并备份。新包解压至独立版本目录，完成 `doctor` 后用备份副本试运行。正式切换时停服务，保留原程序和匹配的数据快照，将服务指向新路径，校验后启动。回滚时同时恢复对应版本程序和备份，切换后产生的新数据需要先行核对。

```sh
# 交互重置指定账号密码，随后该账号的旧会话失效
sudo -u agentworks sh agentworks.sh reset --username admin --data /var/lib/agentworks
# 仅统计超过 30 天且未被业务引用的附件
sudo -u agentworks sh agentworks.sh prune --days 30 --data /var/lib/agentworks
```

附件清理默认只统计。实际清理前先核对未提交的草稿及备份，在同一命令后加 `--apply` 才执行删除。最低保留 7 天。不要清理数据目录中的数据库、WAL 或 SHM 文件。
