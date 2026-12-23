# 调试日志

## 2026-12-24｜首次上云：Studio 后端 + 新前端发布到生产

- 模块：`backend/services/variantService.js`（jimp 版本兼容补丁）、生产 `server.js`（仅追加 Studio 挂载段）、`/www/wwwroot/config/capability.matrix.json`（新增配置文件）、生产数据库（新增 22 个表集合）
- 变更简述：
  1. **备份先行**：`/www/backup/api-code-20261223-2351.tar.gz`（后端代码 11M，排除 node_modules/uploads）、`db-20261223-2351.sql.gz`（整库 6.9M）、`/www/backup/server.js.bak-20261224-0002`（旧 server.js）。
  2. **建表**：按依赖顺序执行 22 个 SQL（studio_p0 → job_reliability → variants → key_usage → knowledge → knowledge_import → p2_agents_briefs → p1_agents_arch → p3_deliverables → p4_projects → p5_project_site → p8_params → p9_skills → p10_orchestration → p10_sketches → p11_media → p12_canvas → p12_canvas_ignored → p15_studio_api → p2_design_language → p1_reference_assets → migrations/b01_001_core_domain），全部 OK；再跑 `backend/scripts/migrate-*.js` 16 个，除 `migrate-b01`（脚本按本地路径找 SQL，线上无该路径，其 SQL 已手工执行）外全部 done。表数 15 → **84**。
  3. **上传代码**：只传"线上没有、本地才有"的 Studio 文件 151 个（约 0.9M），排除 `.tmp-*`、`backups/`、`pnpm-lock.yaml`、`monitor_ph8.js`、`simple_test.js`、`services/pick-folder.ps1`。**未覆盖任何线上同名文件**（ph8/gateway/upload/usage/content/admin 等经典接口保持线上版本）。后端文件数 113 → 264。
  4. **依赖**：线上新增 `mammoth@1.8.0`、`pdf-parse@1.1.1`、`pptxgenjs@4.0.1`（`--no-save`，不改 package.json）；原有 `jimp@1.6.1` 不动。
  5. **jimp 兼容**：线上是 jimp 1.x（导出在 `.Jimp`，`resize` 用对象参数），本地开发是 0.22（`Jimp.read` / `resize(w,h,mode)`）。`variantService.js` 改为 `JimpPkg.Jimp || JimpPkg`，尺寸缩放按 `Jimp.RESIZE_BILINEAR` 是否存在分流，两代都能跑。
  6. **server.js 补丁**：以线上版为基底，只追加 Studio 的 31 行挂载（providers/keys/rbac 守卫/jobs/studio/knowledge/design-languages/reference-assets/agents/…/rbac）+ `uploads/studio` 静态 + `recoverInterruptedJobs()`；**没有**加 `legacyEgressGuard`、**没有**加 `/api/auth/register`（线上本就没有）。
  7. **配置补齐**：`providers/capability.js` 读 `../../config/capability.matrix.json`，线上路径解析到 `/www/wwwroot/config/`。该目录原本已有 `video_capabilities.json`（同一套约定），照此补 `capability.matrix.json`（5819B），零代码改动。
  8. **前端**：本地 `dist/` 历史构建残留 900 个文件 1.55G（大量旧 `.js.map`），先清空重建，现 26 个文件 19.8M；旧 `assets/` 清空后发布到 `/www/wwwroot/kbitai.com.cn/aitools/architect/`。
- 备注：
  1. **验证结果**：`/api/health` 200；经典接口 `/api/settings` 200、`/api/auth/login` 空提交 400、`/api/ph8/models` 200；Studio 新接口 providers/jobs/projects/knowledge/design-languages/reference-assets/briefs/deliverables/agents/artifacts/reports/review-queue/employees 全部 **401（已挂载、待登录）**；`/api/quality`、`/api/asset-tags` 根路径 404 属正常（需带子路径）。
  2. 前端首页 200，标题「首席图像架构师 / Chief Image Architect」，入口 `index-CsP80cNr.js`、`index-C9GTDeT4.css` 均 200。
  3. 前端旧版备份失败（`/www/backup` 属 root，tar 未加 sudo）；旧构建已在发布时清掉，如需回退要按旧提交重新 `npm run build`。
  4. 新增 `uploads/studio`（www:www 775）作为生成产物落盘与静态访问目录。
