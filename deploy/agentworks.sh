#!/bin/sh
set -eu
umask 077
ROOT=$(CDPATH='' cd -P "$(dirname "$0")" && pwd)
export AGENTWORKS_DATA="${AGENTWORKS_DATA:-$ROOT/.trial}"
export TZ="${TZ:-Asia/Shanghai}"
platform=$(uname -s)
arch=$(uname -m)
if [ "$platform" != Linux ]; then
  echo "此部署包仅支持 Linux。" >&2
  exit 1
fi
case "$arch" in
  x86_64|amd64) target=x64 ;;
  aarch64|arm64) target=arm64 ;;
  *) echo "不支持的 CPU 架构 $arch" >&2; exit 1 ;;
esac
if [ "$target" != '@@ARCH@@' ]; then
  echo "本机为 $arch，请使用 Linux $target 部署包。" >&2
  exit 1
fi
node="$ROOT/bin/node"
if [ ! -x "$node" ]; then
  echo "运行环境不可执行，请检查解压是否完整、权限和文件系统挂载选项。" >&2
  exit 1
fi
action=${1:-help}
case "$action" in
  doctor)
    cd "$ROOT"
    sha256sum -c SHA256SUMS
    "$node" --input-type=module -e '
      import { DatabaseSync } from "node:sqlite"
      const libc=process.report.getReport().header.glibcVersionRuntime
      const db=new DatabaseSync(":memory:")
      db.exec("CREATE TABLE probe(ok INTEGER)")
      db.prepare("INSERT INTO probe VALUES (?)").run(1)
      if(db.prepare("SELECT ok FROM probe").get().ok!==1)process.exit(1)
      db.close()
      if(process.arch!=="@@ARCH@@"||process.version!=="@@NODE@@"||!libc)process.exit(1)
      console.log("运行环境可用",process.platform,process.arch,process.version,"glibc",libc)
    '
    echo "数据目录 $AGENTWORKS_DATA"
    ;;
  start)
    if [ "$#" -ne 1 ]; then echo "启动参数请使用环境变量。" >&2; exit 1; fi
    unset AGENTWORKS_INIT_PASSWORD
    exec "$node" "$ROOT/runtime/trial.mjs"
    ;;
  help|--help|-h)
    echo '灵构智能 · 灵工平台 @@VERSION@@ Linux @@ARCH@@ 内测版'
    echo 'sh agentworks.sh doctor       校验运行环境和文件'
    echo 'sh agentworks.sh start        启动内测服务'
    echo '其余操作使用 sh agentworks.sh 后接以下管理命令'
    exec "$node" "$ROOT/runtime/manage.mjs" help
    ;;
  *) exec "$node" "$ROOT/runtime/manage.mjs" "$@" ;;
esac
