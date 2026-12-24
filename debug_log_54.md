# 调试日志

## 2026-12-24｜同步云端：前端部署上线 + 分支推送

### 一、Git 推送

| 远程 | 结果 |
|---|---|
| `origin`（GitHub） | ✅ 已推送分支 `feat/studio-stage-b`，站点建分支跟踪已设置；远程此前只有 `main` |
| `gitee`（Gitee） | ❌ 被网络阻断：`TLS connect error: 0A000126 unexpected eof`，`curl https://gitee.com/` 直接超时（关掉沙箱重试仍不通），属本机到 Gitee 的网络问题，非仓库故障 |

本轮推送含 4 个提交：`43d6234`（清理第二组无用文件）、`77e234c`（删 pnpm-workspace.yaml）、`04cdad4`（字号令牌收尾）及其前置提交。

> 备注：本地 `main` 落后 `feat/studio-stage-b` 202 个提交，`origin/main` 又落后本地 `main` 113 个。本次按「推当前工作分支」处理，未动 `main`。

### 二、前端部署

| 项 | 内容 |
|---|---|
| 构建时间 | 18:18（`npm run build`，15.55s） |
| 上传方式 | paramiko SFTP 传 `/tmp/kb_dist.zip`（22.43 MB，67 个文件）→ `sudo unzip` 落盘 |
| 落盘路径 | `/www/wwwroot/kbitai.com.cn/aitools/architect` |
| 处理动作 | 先备份旧 `index.html` + `assets/` → 删除旧 `assets/` → 铺新 `assets/`、`index.html`、根目录静态资源 → `chown -R www:www` |
| 旧版备份 | `/tmp/kb_dist_bak_202612241826` |
| 后端 | 本次无后端改动，未重启 pm2，未动 Nginx |

### 三、验证（在服务器本机执行 curl，走 127.0.0.1 + Host 头）

```
index=200
asset=index-DoLGfMBQ.js -> 200
deep=200            # /aitools/architect/projects/1 深链刷新
assets 56 个 / 83M
kb-fs-11 命中 assets/index-DYxFcZsA.css
```

- 首页引用资源名 `index-DoLGfMBQ.js`、`index-DYxFcZsA.css` 与本地构建产物完全一致
- `kb-fs-11` 已进入线上 CSS 包，说明字号令牌改动确实生效
- 深链返回 200，SPA 回退规则正常

### 四、备注

1. 本机 `curl` 访问 `https://www.kbitai.com.cn` 超时（与 Gitee 同样的出网问题），故改在服务器侧验证；浏览器端如需确认，建议 Ctrl+F5 强刷后再看
2. 回退方式：`sudo cp -a /tmp/kb_dist_bak_202612241826/index.html /tmp/kb_dist_bak_202612241826/assets /www/wwwroot/kbitai.com.cn/aitools/architect/` 后重载即可
3. 部署脚本为一次性临时脚本，放在 `%TEMP%` 下，未入库
