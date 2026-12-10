# 飞书多维表格附件插件

侧边栏插件。按当前视图的可见行，把带文字水印的图片追加或替换进附件字段。页面、行计划和水印由同一个 Python 进程提供。写入使用当前登录用户的飞书身份，不使用授权码。

仓库：https://github.com/XXuyucheng/feishu-plugin-Image-Upload

## 本地运行

需要 Python 3.11 或更新，以及 Node.js 20 或更新。

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cd ui
npm install
npm run build
cd ..
.venv/bin/python -m app.main
```

服务监听 `0.0.0.0:5173`。本机在多维表格里添加自定义插件时，地址填 `http://127.0.0.1:5173`。不要同时启动 Vite，它也会占用 5173。

改了页面后重新在 `ui/` 执行 `npm run build`。改了 Python 后重启进程。

## 现在的服务器

2026-12-09 部署在腾讯云 `122.51.114.77`，用户 `ubuntu`。

| 项目 | 值 |
| --- | --- |
| 代码目录 | `/home/ubuntu/feishu-plugin/feishu-plugin-Image-Upload` |
| 进程 | systemd 服务 `feishu-plugin` |
| 插件监听 | `0.0.0.0:5173`，只给本机的 nginx 容器访问 |
| 对外地址 | https://plugin.pluginfeishu.site |
| 证书 | `/etc/letsencrypt/live/plugin.pluginfeishu.site/` |
| 反代 | 同一台机器上的 n8n 项目，容器 `n8n-nginx` |

飞书自定义插件地址填 `https://plugin.pluginfeishu.site`，不要写端口，也不要写 5173。云安全组不要放行 5173。80 和 443 由 `n8n-nginx` 占用，这台机器上不要再启动 Caddy。

nginx 配置不在本仓库。它在 n8n 仓库的 `deploy/nginx.conf` 和 `compose.yaml`。`plugin.pluginfeishu.site` 被转到 `http://172.18.0.1:5173`，这是 `n8n_default` 网络的网关。Docker 重建后如果网关变了，要同时改 nginx 里的这个地址，并在容器里重新确认能打开页面。

服务器上的 Python 是 3.12.3。

### 更新插件

```bash
cd ~/feishu-plugin/feishu-plugin-Image-Upload
git pull
.venv/bin/pip install -r requirements.txt
cd ui
npm install
npm run build
sudo systemctl restart feishu-plugin
systemctl is-active feishu-plugin
```

最后一行应是 `active`。只改页面时，构建完成后也可以不重启。改了 Python 必须重启。

### 更新 nginx

nginx 或证书挂载有改动时，在 n8n 仓库提交并推送，然后在服务器上：

```bash
cd ~/n8n
git pull
docker compose --profile prod up -d nginx
```

不要对整个 n8n 项目执行 `docker compose down`。

### 确认对外地址

在自己的电脑上打开 https://plugin.pluginfeishu.site ，应看到「附件预览」，并且没有证书警告。普通浏览器里「生成预览」和「确认写入」不可用，这是正常的。写入要在多维表格的插件面板里做。
