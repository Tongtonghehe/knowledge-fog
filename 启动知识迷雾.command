#!/bin/zsh
set -eu
umask 077
cd -- "${0:A:h}"
export PATH="/opt/homebrew/opt/node@24/bin:/usr/local/opt/node@24/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)' >/dev/null 2>&1; then
  echo '请先安装 Node.js 24 或更新版本。'
  exit 1
fi
if [[ ! -d node_modules/express || ! -f atlas-study/关系地图.html || ! -f dist/plugins/knowledge-fog/SKILL.md ]]; then
  echo '未找到完整的运行文件。请完整解压交付包，或在源码目录按 README 安装依赖并构建。'
  exit 1
fi

# Reuse only this checkout, version and data directory. Leave other listeners alone.
exec node --input-type=module <<'FOG_DESKTOP'
import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { workspaceInfo } from "./src/app.ts";
import { serve } from "./src/server.ts";

function available(port) {
  return new Promise((resolve,reject)=>{
    const probe=createServer();
    probe.once("error",e=>e.code==="EADDRINUSE"?resolve(false):reject(e));
    probe.listen(port,"127.0.0.1",()=>probe.close(()=>resolve(true)));
  });
}
function display(url) {
  console.log("知识迷雾  "+url);
  if(process.env.FOG_NO_OPEN!=="1") execFile("/usr/bin/open",[url],err=>{
    if(err)console.log("请在浏览器打开上方地址。");
  });
}
const here=workspaceInfo();
for(let port=4175;port<4185;port++) {
  const url="http://127.0.0.1:"+port+"/";
  if(await available(port)){
    serve(port,()=>{
      display(url);
      console.log("保留这个窗口可继续使用，按 Control + C 停止服务。");
    });
    break;
  }
  try {
    const response=await fetch(url+"api/agent",{signal:AbortSignal.timeout(800),redirect:"error"});
    const active=await response.json();
    if(response.ok&&active.project===here.project&&active.version===here.version&&active.dataDir===here.dataDir){
      console.log("已连接同一版本的本机知识库。");
      display(url);
      break;
    }
  } catch { /* reserved by another local process */ }
  if(port===4184) throw new Error("本地端口已占用，请用 ./fog serve --port 选择其他端口。");
}
FOG_DESKTOP
