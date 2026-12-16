# 网站与桌面端 AI 工作约定

- 默认使用简体中文。此仓库为 `git@github.com:lizesheng0313/mail-app.git`，包含 `mail_frontend/` 与 `mail_desktop/`；后端、Android、小程序和功能 Spec 在主仓 [fmm_email](https://github.com/lizesheng0313/fmm_email)。
- 只使用 `main`，开发与提交均在 `main`，不创建或切换分支。提交标题使用实际变更的中文概述，不需要任务号。不强推，不覆盖他人修改。
- 接手 AI 只负责开发、维护 Spec、必要本地验证、提交和推送。完成后交付提交号、影响端和待验收项。
- Jenkins 构建、部署、生产 SQL、小程序上传／提审／发布、GitHub Release 和桌面公告由原会话 AI 负责。接手 AI 不触发 Jenkins、GitHub Actions，不创建 `desktop-ci/*` 或正式发布标签，不发布 Release；用户调整分工后按新指令执行。
- 交接主文档：[DEVELOPMENT_HANDOFF.md](https://github.com/lizesheng0313/fmm_email/blob/main/DEVELOPMENT_HANDOFF.md)。当前本机对应 `/Users/lizesheng/web/mail_service/DEVELOPMENT_HANDOFF.md`，主仓约定在其 `AGENTS.md`。
- 修改前阅读对应 Spec。跨模块新功能先维护主仓 `docs/specs/<功能名>/spec.md`；完成后如实记录已验证与未验证内容，模拟结果不作为实号成功证据。
- 复用现有 `CustomSelect`、确认组件、统一聊天助手与业务接口；页面只保留必要业务字段、按钮、状态和错误，不添加教程、解释段落或实现文案。
- 不提交 `.local/`、环境文件、账号密码、token、Jenkins／微信密钥、本机测试页、截图及构建产物。不在日志输出凭据。
- 当前辅助邮箱自动绑定只支持桌面端，网页显示「仅支持桌面端」。辅助绑定使用本机 Chrome／Edge 原生 CDP，不用 Playwright、不回退服务器浏览器、不使用 iframe；通用 `local_browser` 工作流组件仍保留原实现。
