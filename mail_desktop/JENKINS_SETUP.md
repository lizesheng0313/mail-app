# 桌面应用构建与部署

## 任务

| 项目 | 配置 |
| --- | --- |
| Jenkins | `mail_desktop_deploy`，禁止并发 |
| 来源 | `main`，`mail_desktop/Jenkinsfile.simple` |
| 构建 | `.github/workflows/build.yml`，macOS 通用包和 Windows x64 |
| 版本 | `DESKTOP_VERSION` 留空时递增最新正式版补丁号，指定版本必须高于当前正式版 |
| 重新部署 | `DEPLOY_ONLY` 默认关闭，开启时必须指定最新已发布版本 |
| 签名 | GitHub Actions 的 Tauri 签名凭据，Jenkins 不接收签名密码 |
| GitHub 查询 | 遵守 GitHub `Retry-After` 和配额恢复时间，限流期间等待；支持已配置的 `GITHUB_TOKEN`，认证头仅发送至 GitHub API |
| 网站 | 桌面部署成功后自动触发 `mail_fronted` 并等待结果 |

## 发布规则

- Jenkins 使用 `github-ssh` 推送 `desktop-ci/<版本>/<构建号>` 标签，按标签、提交和 GitHub Actions 运行编号等待。手动触发入口保留。发布时禁止覆盖正式版本标签。
- macOS 和 Windows 的安装包、更新包及签名全部齐备后，写入 `mail_frontend/src/config/desktopRelease.ts` 并创建正式 Release。
- 桌面端从 `src-tauri/target/desktop-assets/web` 嵌入页面，网站原图保持不变。上传前检查页面资源、帮助图片、二维码和安装包内容，记录文件大小。Mac 通用包另检查双架构和图标尺寸。
- 主包只包含 `browser/worker.cjs`，构建校验禁止携带 Node 或驱动目录。Release 另含 Apple Silicon、Intel Mac、Windows x64 三份独立组件，文件名包含 Playwright 版本、平台及内容指纹。
- Jenkins 核对 Release 文件哈希、组件文件清单及客户端内置指纹。已部署的相同归档直接复用，新增归档在服务器校验后原子切换。三份组件公网检查通过后才部署安装包和更新清单。
- 部署使用 Jenkins 的 `server-ssh-key` 和流水线配置的服务器。下载路径为 `/var/www/html/downloads`，更新清单目录为 `/var/www/html/desktop-updates`。任一平台失败时不部署旧包。
- 验收入口为 [下载页](https://zjkdongao.cn/download)、[Apple Silicon 清单](https://zjkdongao.cn/desktop-updates/darwin-aarch64/latest)、[Intel 清单](https://zjkdongao.cn/desktop-updates/darwin-x86_64/latest) 和 [Windows 清单](https://zjkdongao.cn/desktop-updates/x86_64-pc-windows-msvc/latest)。
- 核对版本、下载文件与更新签名后，公告管理发布本版唯一的桌面端版本更新公告。使用 `release_note` 场景、`desktop` 客户端和不带 v 的版本号。公告包含更新内容和下载入口，公开版本说明接口返回相同内容。

## Nginx

```nginx
server {
    listen 443 ssl;
    server_name zjkdongao.cn;

    # 下载文件
    location /downloads/ {
        alias /var/www/html/downloads/;
        autoindex off;
        add_header Content-Disposition 'attachment';
    }

    # 更新检查接口
    location /desktop-updates/ {
        alias /var/www/html/desktop-updates/;
        default_type application/json;
        add_header Access-Control-Allow-Origin *;
    }
}
```
