# 智能题库答题网页

上传 Word、PDF、TXT 或 Markdown 文件，后端提取文本并调用 DeepSeek API，把排版混乱的题库整理成选择题和填空题。

## 本地运行

1. 安装依赖：

```powershell
npm install
```

2. 新建 `.env`：

```env
OPENAI_API_KEY=你的DeepSeek API Key
OPENAI_BASE_URL=https://api.deepseek.com
OPENAI_MODEL=deepseek-chat
PORT=3000
```

3. 启动：

```powershell
npm start
```

打开 `http://localhost:3000`。

## 部署成可转发链接

推荐用 Render 部署，因为当前项目是 Express 后端加静态网页，Render 可以直接跑 `npm start`。

1. 把整个项目上传到 GitHub 仓库。
2. 打开 Render，选择 `New` -> `Web Service`。
3. 连接你的 GitHub 仓库。
4. Build Command 填：

```text
npm install
```

5. Start Command 填：

```text
npm start
```

6. 在 Environment 里添加：

```env
OPENAI_API_KEY=你的DeepSeek API Key
OPENAI_BASE_URL=https://api.deepseek.com
OPENAI_MODEL=deepseek-chat
```

7. 部署完成后，Render 会给你一个 `https://xxx.onrender.com` 链接，把这个链接发给朋友即可。

不要把 `.env` 上传到 GitHub，里面有你的 API Key。
