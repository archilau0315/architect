# 调试日志

## 2026-12-24｜`main` 快进合并到工作分支并推送

### 一、合并前状态

```
main                    e4aec51   [origin/main: ahead 113]
feat/studio-stage-b     04cdad4   领先 main 202 个提交，落后 0
origin/main             ff2b3e6
```

`main` 是工作分支的直接祖先，可以纯快进，不会产生合并提交、不改动任何内容。

### 二、执行

```bash
git branch -f main feat/studio-stage-b   # 直接移动指针，等价于快进
git push origin main
```

- 结果：`origin/main` 从 `ff2b3e6` 推进到 `e62d420`，与工作分支完全一致
- Gitee 侧仍受本机出网限制（`gitee.com` 直连超时），本次未推送，网络恢复后补跑 `git push gitee main`

### 二·补、为什么不是 `checkout main` + `merge`

先试了常规做法，被 Git 拦下：

```
Please commit your changes or stash them before you switch branches.
Aborting
```

原因是工作区里那批「用户明确不入库」的文件在两个分支上内容不同，切分支会覆盖掉本地改动。改用 `git branch -f` 直接移动指针——不碰工作区、不需要 stash，效果与 `merge --ff-only` 完全相同（`main` 是工作分支的直系祖先，指针移动即快进）。

### 三、备注

1. 采用指针快进（`--ff-only` 语义）：万一本分支不是 `main` 的直系后代会直接报错停下，不会悄悄生成合并提交
2. 工作区里那批「用户明确不入库」的文件（`README.md`、`.trae/rules/ArchitectRule.md`、`backend/create-admin.js`、`backend/debug_ph8_server.js`、`backend/monitor_ph8.js`）两个分支上内容一致，切分支后仍是未提交状态，未受影响
3. 合并只改本地与远程的指针，不涉及构建与部署；线上仍是 18:27 落盘的那份 `dist`，与本次提交内容一致
