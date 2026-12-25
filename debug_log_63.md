# 调试日志

## 2026-12-25｜同步云端：全站国际化版本上线 + 仓库推送

### 一、前端部署

| 项 | 内容 |
|---|---|
| 构建 | 先 `Remove-Item -Recurse dist` 再 `npm run build`（17.88s），产物 27 个文件 / 18.3 MB |
| 上传 | paramiko SFTP 传 `/tmp/kb_dist.zip` → 服务器解压落盘 |
| 落盘 | `/www/wwwroot/kbitai.com.cn/aitools/architect`，先备份旧 `index.html` + `assets/` 到 `/tmp/kb_dist_bak_*`，再删旧 `assets/` 铺新包，`chown -R www:www` |
| 后端 | 无后端改动，未重启 pm2，未动 Nginx |

### 二、发现并修掉的一个问题：dist 残留旧产物

第一次直接打包上传，线上 assets 变成 119 个文件 / 183 MB，其中 `StudioApp-*.js` 有 11 份不同哈希。

- 原因：Vite 的 `outDir` 在项目根之外（`publicDir` 指到 `../public`），构建时不会清空 `dist`，历次构建产物层层堆叠
- 处理：本地删掉整个 `dist` 重新构建，`StudioApp-*.js` 恢复为 1 份，dist 27 个文件 / 18.3 MB，再次上传后线上 assets 16 个文件 / 18 MB
- 后续建议：每次发布前 `rm -rf dist` 再 build，避免把历史产物一起推到服务器

### 三、线上验证（服务器本机 127.0.0.1 + Host 头）

```
index=200
deep=200                     # /aitools/architect/projects/1 深链刷新
js=assets/index-C7sQK10P.js -> 200
css=assets/index-dWgp19vv.css -> 200
assets_files=16              # 清理后
grep "kb-fs-11" 命中 assets/index-dWgp19vv.css
grep "Rerun all images" / "Collapse navigation" 命中 index-C7sQK10P.js
```

入口资源哈希与本地构建产物一致，新英文文案已进入线上包。

### 四、Git 推送

| 远程 | 结果 |
|---|---|
| `origin`（GitHub） | ✅ `feat/studio-stage-b` 与 `main` 均推进到 `fb0b642` |
| `gitee`（Gitee） | ❌ 仍被本机出网阻断：`TLS connect error: 0A000126 unexpected eof`，关闭沙箱重试同样失败 |

Gitee 待网络恢复后补推：`git push gitee main; git push gitee feat/studio-stage-b`

### 五、回退方式

```
sudo cp -a /tmp/kb_dist_bak_<时间戳>/index.html /tmp/kb_dist_bak_<时间戳>/assets /www/wwwroot/kbitai.com.cn/aitools/architect/
```

本次备份目录时间戳由部署脚本创建时自动生成，位于 `/tmp/kb_dist_bak_*`。

### 六、备注

1. 本机直连 `https://www.kbitai.com.cn` 与 Gitee 均超时（同一出网问题），故验证在服务器侧完成；浏览器查看请 Ctrl+F5 强刷
2. 部署脚本为一次性临时脚本，放在 `%TEMP%` 下，未入库
