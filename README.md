<div align="center">
  <img src="docs/screenshots/logo.png" width="92" alt="TeMates logo" />
  <h1>TeMates</h1>
  <p><strong>Microsoft Teams 智能会议记录与纪要桌面助手</strong></p>
  <p>像腾讯会议的 AI 纪要一样，把 Teams 会议变成结构化、可检索、可执行的会议纪要。</p>

  [![License: MIT](https://img.shields.io/badge/license-MIT-2E7D5B?style=flat-square)](LICENSE)
  [![Electron](https://img.shields.io/badge/Electron-45.8.2-153A30?style=flat-square&logo=electron&logoColor=white)](package.json)
  [![React](https://img.shields.io/badge/React-19-153A30?style=flat-square&logo=react&logoColor=white)](package.json)
  [![Platform](https://img.shields.io/badge/platform-Windows%20x64-D95D36?style=flat-square)](#下载与安装)
</div>

> **English overview** — TeMates is a local-first Windows desktop companion for Microsoft Teams meetings. It captures system audio (loopback) and your microphone as two separate tracks, transcribes them with any OpenAI-compatible ASR service (including one-click import of speech models from the local model service, or optional local faster-whisper), generates structured Chinese meeting minutes with an LLM (including one-click import of models from the local model service configuration; deterministic extractive fallback when no model is configured), syncs Teams calendars through Microsoft Graph or Outlook ICS, and exports Markdown. The interface uses a Microsoft Teams-inspired purple-and-white theme with Segoe UI / Microsoft YaHei typography, a compact 1180 × 760 default window, and a small always-on-top mini recording bar (380 × 112) that replaces the main window while recording. No Teams bot or admin deployment is required. MIT licensed.

---

## 目录

- [为什么是 TeMates](#为什么是-temates)
- [界面预览](#界面预览)
- [功能特性](#功能特性)
- [下载与安装](#下载与安装)
- [使用方法](#使用方法)
  - [1. 配置语音转写与 AI 模型](#1-配置语音转写与-ai-模型)
  - [2. 接入 Microsoft Teams 日历（可选）](#2-接入-microsoft-teams-日历可选)
  - [3. 录制一场 Teams 会议](#3-录制一场-teams-会议)
  - [4. 查看、校对与导出纪要](#4-查看校对与导出纪要)
  - [5. 导入已有转写或手动添加会议](#5-导入已有转写或手动添加会议)
- [AI 服务配置参考](#ai-服务配置参考)
- [录音与纪要生成原理](#录音与纪要生成原理)
- [数据、隐私与合规](#数据隐私与合规)
- [常见问题](#常见问题)
- [从源码运行与开发](#从源码运行与开发)
- [项目结构](#项目结构)
- [测试与验证](#测试与验证)
- [路线图与贡献](#路线图与贡献)
- [License](#license)

---

## 为什么是 TeMates

Microsoft Teams 自带录制与转写，但通常受租户策略、许可证和管理员设置限制，而且保存下来的是一段录像或一份逐字稿，不是可以直接发到群里的“会议纪要”。TeMates 把这件事搬到**你自己的电脑**上完成：

- **不需要 Teams 管理员权限，不是机器人（Bot）**：不加入会议、不调用 Teams 录制接口，因此不会在会议里多出一个“录制机器人”，也不会触发租户的录制策略限制。
- **同时记录两边声音**：系统声音回环捕获 Teams 远端参会人，本机麦克风捕获你的发言；两路分开转写并标注来源，回放时混合成一条录音。
- **从逐字稿到行动项**：自动生成会议概览、核心要点、决议事项、待办事项（负责人 / 截止时间 / 优先级）、风险与关注、金句摘录。
- **本地优先**：会议记录、录音与全文转写只保存在本机；没有账户体系、没有遥测；云端转写与模型服务由你自己选择。
- **没有 API Key 也能用**：只配置转写时，用规则提取生成“基础纪要”；什么都不配置时，仍可录音并手动导入已有的 Teams 转写文本。
- **Microsoft Teams 风格紫白界面**：紫色主色、白色卡片与浅紫画布，记录、转写、纪要与设置集中在一个清晰的工作台里。

## 界面预览

> 下列截图来自开发时的隔离演示目录（仅截图脚本设置 `TEMATES_KEEP_SAMPLES=1` 时使用）；截图中的会议、人物与对话均为**模拟内容**，用于展示界面与纪要结构。**应用正常启动时不会显示任何演示数据**：启动时会自动清理带有演示标记的记录（备份到数据目录的 `sample-meetings.backup.json`），会议记录、全文转写与详情接口对演示记录均不可见，界面上的输入框也不包含示例文字。

| 工作台 | 会议详情 · 智能纪要 |
| --- | --- |
| ![工作台](docs/screenshots/home.png) | ![会议详情](docs/screenshots/meeting-detail.png) |

| 全文转写（区分远端 / 本机） | 录音室（点击展开） |
| --- | --- |
| ![全文转写](docs/screenshots/transcript.png) | ![录音室](docs/screenshots/studio.png) |

| 迷你录制条（开录后自动切换） | 设置：Microsoft Teams 集成 |
| --- | --- |
| ![迷你录制条](docs/screenshots/mini-recording.png) | ![Teams 集成设置](docs/screenshots/settings-teams.png) |

> 以上截图均取自默认的紧凑窗口（1180 × 760）；开始录制后主窗口会自动收起到 380 × 112 的置顶迷你录制条。

## 功能特性

| 模块 | 能力 |
| --- | --- |
| 会议采集 | 系统声音回环 + 本机麦克风双轨录制；暂停 / 继续；混合回放录音（WebM / Opus 32 kbps）；支持关联 Teams 日历会议或“快速会议” |
| 实时转写 | 每 8–60 秒（默认 15 秒）生成带时间戳的片段；远端与麦克风分别标注；录音室实时字幕；单个片段失败时结束后自动重试完整转写 |
| 会议纪要 | OpenAI 兼容模型生成结构化纪要：概览、要点、决议、待办、风险、亮点；失败或未配置时自动降级为**基础提取模式**并提示人工复核 |
| Teams 日历 | Microsoft Graph OAuth（PKCE，只读 `Calendars.Read`）或 Outlook ICS 订阅；周期性事件展开、取消 / 全天事件过滤；读取主题、时间、参会人、组织者、Teams 入会链接 |
| 会议管理 | 工作台快速记录、会议统计与常用入口；会议列表筛选与搜索；全文转写内搜索；重新转写 / 重新生成纪要；删除记录及录音；启动时自动清理演示数据 |
| 导入与添加 | 手动添加会议（含入会链接、参会人）；导入已有转写文本（支持 `[mm:ss] 姓名：内容` 格式）并生成纪要 |
| 导出 | 一键复制 Markdown；导出 `.md` 文件（含元信息、纪要、待办表格与全文转写） |
| 界面与本地化 | Microsoft Teams 风格紫白配色；Segoe UI / 微软雅黑字体；中文界面与精简文案；数据目录可配置；API Key 与 Microsoft 令牌经系统凭据加密 |
| 紧凑界面与迷你录制 | 默认窗口 1180 × 760，最小 1020 × 660，全套紧凑排版；开始录制后自动收起到 380 × 112 置顶迷你录制条，可暂停、结束或展开，停止后恢复原窗口并进入详情 |
| 本机模型导入 | AI 纪要与语音转写均可选择“本机模型服务”，一键读取本机已配置的可用模型，自动加密保存接入信息并在下拉框中切换 |
| 离线选项 | 本机 faster-whisper 转写（可选安装）+ Ollama 本地模型生成纪要 |

## 下载与安装

### 推荐：安装包

1. 前往 [Releases](https://github.com/MagicTokenKing/TeMates/releases/latest) 下载最新的 `TeMates-Setup-1.0.6.exe`。
2. 双击安装，按向导选择安装目录；安装完成后桌面与开始菜单会出现 **TeMates** 快捷方式。
3. 当前安装包**未做代码签名**，Windows SmartScreen 可能提示“Windows 已保护你的电脑”。确认文件来自本仓库 Releases 后，点击“更多信息 → 仍要运行”即可。

系统要求：

- Windows 10（1903 及以上，建议 21H2+）或 Windows 11，x64。
- Microsoft Teams 桌面客户端或浏览器中的 Teams 网页版。
- 无需安装 Node.js 或 Python（仅当选择“本机 faster-whisper / Ollama”时才需要额外安装）。
- 可用的默认音频输出设备与麦克风；建议佩戴耳机。

### 也可以直接运行源码

见[从源码运行与开发](#从源码运行与开发)。

## 使用方法

### 1. 配置语音转写与 AI 模型

打开左侧 **设置**：

1. **01 · AI 会议纪要**
   - 选择服务商（本机模型服务 / DeepSeek / OpenAI / 通义千问 / 硅基流动 / Ollama / 自定义兼容接口）。
   - 选择 **本机模型服务** 时，TeMates 会自动读取本机已配置的可用模型；在“可用模型”下拉框中切换，点击 **测试连接** 后 **保存**。
   - 使用云端服务时填写 API Key（Ollama 不需要），同样先 **测试连接** 再 **保存**。
   - 不配置或调用失败时，TeMates 会使用“基础提取模式”生成纪要，并在界面明确提示需要人工复核。
2. **02 · 语音转写**
   - 选择服务商（本机模型服务 / OpenAI / Groq / 硅基流动 / 本机 faster-whisper / 自定义兼容接口），填写 API Key（本机模式不需要）。
   - 选择 **本机模型服务** 时，TeMates 会自动读取本机可用的语音模型（如语音识别、语音听写），在“可用模型”下拉框中切换后测试连接并保存。
   - 识别语言默认“中文（普通话）”，也可设为自动识别。
   - 点击 **测试连接**：云端服务会发送一段 1.5 秒静音 WAV 进行验证；本机模式会检查 Python 与 `faster_whisper` 是否可用。
   - 实时分片长度、本机发言人称呼、是否自动生成纪要位于 **04 · 通用与数据**。

> 首次使用建议先只配置转写，确认录音与文字稿流程正常，再配置 AI 模型。

### 2. 接入 Microsoft Teams 日历（可选）

在 **设置 → 03 · Microsoft Teams 日历** 中选择一种方式：

- **Microsoft Graph（推荐）**：填写 Azure 应用的客户端 ID 与租户 ID，点击“连接 Microsoft 账户”，在浏览器中登录并同意只读日历权限。连接成功后会自动同步过去 2 天到未来 30 天的会议。
- **Outlook ICS 订阅**：粘贴 Outlook 网页版“发布日历”生成的 ICS 链接，点击“保存并同步”。

完整的 Azure 应用注册步骤、权限、ICS 获取方式与故障排查见 **[docs/teams-integration.md](docs/teams-integration.md)**。

不配置日历也完全可用：在录音室选择“快速会议”，或在“会议记录 → 添加会议”中手动添加。

### 3. 录制一场 Teams 会议

**开始录制**

1. 先加入 Teams 会议，确认对方声音从默认扬声器或耳机播放。
2. 从左侧 **开始录制**、工作台 **常用入口 → 开始录制**，或在“会议记录”中点击已安排会议的 **开始录制**，进入 TeMates 录音室。
3. 在录音室的“关联会议”下拉框中选择对应会议（也可选择“快速会议”）；若该会议带有 Teams 链接，可点击 **打开 Teams 会议** 入会。随后确认：
   - “系统声音”会自动捕获 Teams 远端参会人（通过默认扬声器 / 耳机回环）。
   - “本机麦克风”捕获你的发言。
   - 实时转写是否开启（取决于是否配置了转写服务）。
4. 勾选 **“我已告知参会者并获录音许可”**，点击 **开始录制**。
5. 开始后窗口自动收起到 **380 × 112 的置顶迷你录制条**：显示计时，可暂停 / 继续、结束或展开；点击展开可回到完整录音室查看实时转写，再点 **迷你窗口** 可再次收起。
6. 点击结束录制后窗口恢复原大小并跳转到会议详情：先保存录音，再进行转写与纪要生成，处理在后台进行。

**快速会议**：在录音室“关联会议”选择“快速会议”，填写主题（留空自动命名为“快速会议 · 月日 时:分”），按相同步骤开始即可。

录音小贴士：

- 先入会并确认扬声器有声音，再点击开始录制；录制期间不要关闭 TeMates。
- 建议佩戴耳机，减少麦克风重复拾取远端声音与回声。
- 关闭通知、音乐等无关声音，系统回环会捕获电脑正在播放的全部声音。
- 如果系统声音或麦克风有一路不可用，录音室会显示黄色提示并继续用另一路录制；两路都不可用时会报错且不会开始。
- 录制中 **不要退出应用**：录音在点击“结束并生成纪要”时才写入磁盘；异常退出后该会议会标记为“处理异常”，需要重新录制。

### 4. 查看、校对与导出纪要

会议详情页包含三个标签页：

- **智能纪要**：会议概览、核心要点、决议事项、风险与关注、待办事项（负责人 / 截止时间 / 优先级）、会议亮点。
  - 右上角 **重新生成纪要** 会复用现有文字稿重新调用模型；**重新转写** 会丢弃旧文字稿并用完整录音重新识别（需要确认）。
  - 当使用基础提取模式时，顶部会显示黄色提示，建议配置模型后重新生成或人工复核。
- **全文转写**：带时间戳的逐段文字稿；`远端参会人` 来自系统声音，`我的称呼` 来自麦克风；支持关键词搜索与高亮。导入的带姓名文本会保留原始发言人。
- **录音回放**：播放混合后的 WebM / Opus 录音（仅在本机）。

右上角操作：

- **复制 Markdown**：把完整纪要（含全文转写）复制到剪贴板。
- **导出 Markdown**：保存为 `.md` 文件，默认文件名 `会议主题_YYYY-MM-DD.md`。
- **删除**：同时删除该会议的录音、文字稿与纪要，操作前会二次确认。

### 5. 导入已有转写或手动添加会议

- **导入转写**：在“会议记录”点击 **导入转写**，填写主题、日期时间并粘贴文字稿，TeMates 会按时间戳与发言人解析后直接生成纪要。推荐格式：

  ```text
  [00:00] 张三：今天主要确认三件事：交付节点、测试安排和上线风险。
  [00:18] 李四：测试环境本周五前准备好，我负责跟进。
  ```

  没有时间戳或发言人的纯文本也可以导入，会合并为一段文字稿。
- **添加会议**：在“工作台”或“会议记录”点击 **添加会议**，填写主题、起止时间、Teams 链接（可选）与参会人；保存后会出现在“会议记录”中，可直接点击 **开始录制** 或在详情页 **进入录音室**。

## AI 服务配置参考

所有服务都走 OpenAI 兼容接口：语音转写调用 `POST {Base URL}/audio/transcriptions`，纪要生成调用 `POST {Base URL}/chat/completions`。

### 大语言模型（生成纪要）

| 预设 | Base URL | 默认模型 | 说明 |
| --- | --- | --- | --- |
| 本机模型服务 | 自动导入 | 自动导入 | 从本机已配置的模型中一键导入，下拉切换；接入信息加密保存，界面不显示底层细节 |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | 中文纪要效果稳定，推荐国内用户 |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | 官方 API 或兼容网关 |
| 通义千问（DashScope） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | 阿里云百炼兼容模式 |
| 硅基流动 SiliconFlow | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-72B-Instruct` | 以控制台实际可用模型名为准 |
| Ollama | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` | 本机模型，无需 Key；先 `ollama pull qwen2.5:7b` |
| 自定义 | 自填 | 自填 | 任意兼容 `/chat/completions` 的服务 |

### 语音转写

| 预设 | Base URL | 默认模型 | 说明 |
| --- | --- | --- | --- |
| 本机模型服务 | 自动导入 | 自动导入 | 从本机模型服务读取语音识别 / 听写模型，下拉切换并自动加密保存接入信息 |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini-transcribe` | 支持 `audio/webm` 分片直传 |
| Groq | `https://api.groq.com/openai/v1` | `whisper-large-v3-turbo` | 速度快、成本低 |
| 硅基流动 SiliconFlow | `https://api.siliconflow.cn/v1` | `FunAudioLLM/SenseVoiceSmall` | 若服务端不接受 WebM 分片，请改用 OpenAI / Groq / 本机模式 |
| 本机 faster-whisper | — | `small`（可改 `base` / `medium` 等） | 离线转写，需本机 Python 安装依赖 |
| 自定义 | 自填 | 自填 | 任意兼容 `/audio/transcriptions` 的服务 |

#### 可选：启用本机 faster-whisper 离线转写

```powershell
# 在已安装 Python 3.10+ 的环境中
pip install -r python/requirements.txt

# 如 python 不在 PATH 中，可指定解释器（安装版同样生效）
setx TEMATES_PYTHON "C:\Path\To\python.exe"
```

设置中转写服务选择 **本机 faster-whisper**，模型填 `small`（或 `tiny` / `base` / `medium`），点击“测试连接”。首次转写会下载模型（约几百 MB，取决于模型大小），请保持网络可用。默认使用 CPU + int8；可通过环境变量 `TEMATES_WHISPER_DEVICE`、`TEMATES_WHISPER_COMPUTE` 调整。

> 本机模式在分片转写时每次调用都会重新加载模型，速度明显慢于云端服务，适合对隐私要求高、会议时长适中的场景。

## 录音与纪要生成原理

### 双轨采集

```text
Teams 远端声音 ──▶ 系统回环（Electron getDisplayMedia / loopback）──▶ 分片转写（远端参会人）──┐
                                                                                              ├─▶ 合并为 audio.webm 回放
本机麦克风     ──▶ getUserMedia（回声消除 / 降噪 / 自动增益）    ──▶ 分片转写（我的称呼）  ──┤
                                                                                              │
                                                              完整文字稿 ◀── 失败/手动重转 ───┘
                                                                  │
                                                                  ▼
                                             LLM 结构化纪要（失败/未配置 → 基础提取模式）
```

- 系统声音通过 Electron 主进程的 `setDisplayMediaRequestHandler` 自动选择主屏幕并请求 `audio: 'loopback'`，不弹出屏幕选择框，也不录制视频内容。
- 两路音轨分别按 8–60 秒切成独立 WebM/Opus 分片；仅当配置了转写服务时才上传分片。某一路长时间静音/无声时，转写结果为空，不产生片段。
- 所有分片写入同一个会议的转写数组，按开始时间排序；同一时间窗口内远端片段排在本机片段之前。
- 停止录制后，主进程先等待尚未返回的实时分片，再保存混合音频并启动处理流水线：
  1. 若没有任何转写片段、或实时分片有失败、或用户点击“重新转写”，则把**完整录音**上传转写并替换文字稿（保留 `发言人` 中性标签）。
  2. 若配置了模型，则调用 LLM；失败时自动降级为基础提取并保留警告信息。
  3. 写入 `ready` 状态与纪要。
- 未配置转写但已保存录音时，会议状态为“仅录音”，之后配置转写服务可在详情页点击“转写并生成纪要”。

### 基础提取模式（无模型 / 模型失败时）

- 完全本地、确定性的规则引擎，不调用任何模型。
- 仅从转写**原句**中按提示词筛选核心要点、决议、待办、风险与亮点，不生成原文没有的内容；负责人无法确定时写“待定”，截止时间未说明时写“待定”，优先级默认“中”。
- 基础模式在界面与导出的 Markdown 中都会明确标注“未经大模型润色，建议人工复核”。
- 它无法理解复杂指代、跨句推理或口语纠正，只应作为兜底方案。

### 发言来源与局限

- 系统声音统一标为“远端参会人”，麦克风标为“我（本机）”（可在设置中改成你的姓名）。因此 TeMates 能区分“远端 vs 本机”，但**无法自动区分远端多位参会人的姓名**。
- 若已有带真实姓名的文字稿（例如 Teams 自带转写），使用“导入转写”可以获得更准确的发言人归属与纪要引用。
- 远端能量很低的片段可能被识别为空；实时分片之间不共享上下文，因此长会议中的人名、术语偶有识别错误，可通过“重新转写”用完整录音重跑，或在纪要中人工校正。

## 数据、隐私与合规

- **本地存储**：默认位于 `%APPDATA%\TeMates\data\`（`settings.json`、`meetings.json`、`graph-tokens.json`、`recordings\<会议ID>\audio.webm`）。设置页可直接打开数据目录。
- **密钥加密**：API Key 与 Microsoft 令牌经 Electron `safeStorage`（Windows DPAPI）加密后保存；渲染进程与 `settings:get` 接口永远拿不到明文 Key。
- **网络请求**：仅在以下情况发生——录制中转写分片 / 重新转写、录制结束或手动生成纪要、测试连接、Microsoft Graph 登录与日历读取、ICS 订阅读取、打开 Teams 入会链接。没有遥测、统计或自动更新请求。
- **没有云端账户**：TeMates 项目维护者不接收你的会议数据；但转写与纪要会发送给你配置的第三方服务（如 DeepSeek、OpenAI、Groq 等），请阅读其隐私政策；敏感会议建议使用本机 faster-whisper + Ollama。
- **删除数据**：会议详情页“删除”会同时删除录音目录；退出应用后删除 `%APPDATA%\TeMates\data\` 可清空全部数据与密钥；设置页可断开 Graph、清除 API Key。
- **录音合规**：开始录制前必须勾选“已告知参会者并获得录音许可”。请遵守所在地法律、公司保密制度与会议参与者的合理预期。

完整说明见 **[docs/privacy.md](docs/privacy.md)**。

## 常见问题

**Q：录制时没有捕获到系统声音 / 只有本机麦克风？**
A：确认 Teams 正在通过默认扬声器或耳机播放声音；检查 Windows 音量合成器没有把 TeMates 静音；不要在会议中途切换默认输出设备（如从扬声器切到蓝牙耳机）；关闭独占模式音频增强软件。录音室顶部出现黄色提示即表示只捕获了其中一路，该提示在录制结束后仍可在详情页 `error` 中查看。

**Q：录音室显示“未能捕获系统声音”，但我只用麦克风可以吗？**
A：可以。TeMates 会继续录制麦克风并提示警告，但此时无法记录 Teams 远端参会人的声音。请优先排查系统输出设备后重新开始录制。

**Q：实时转写片段很少，或出现“实时片段识别失败”？**
A：单个片段失败不会中断录制；结束时 TeMates 会自动改为上传完整录音重试一次。请检查：API Key 是否有余额、Base URL 是否以 `/v1` 结尾、模型名称是否存在、服务商是否支持 `audio/webm`。错误详情会显示在会议详情的警告条中。

**Q：调用模型报 401 / 429 / 404 / 400？**
A：401 通常是 Key 错误或过期；429 是限流或余额不足；404 是 Base URL 或模型名错误；400 出现在某些网关不支持 `response_format` 时，TeMates 会自动去掉该参数重试一次。可在设置页用“测试连接”逐步排查。

**Q：为什么纪要没有识别出我的待办，或者负责人写了“待定”？**
A：模型只根据转写内容提取，而且提示词要求“不确定时不要猜测”；转写里没有明确说“谁、在什么时候前、做什么”时，宁可写“待定”。建议在会议中明确说出负责人和日期，或会后直接编辑导出的 Markdown。

**Q：导入的转写没有发言人 / 时间戳？**
A：纯文本会合并为一段文字稿，仍可生成纪要，但引用与发言人区分会变弱。推荐使用 `[mm:ss] 姓名：内容` 每行一条的格式；支持 `[hh:mm:ss]`，也支持没有方括号的 `mm:ss 姓名: 内容`。

**Q：Microsoft Graph 连接失败？**
A：请对照 [docs/teams-integration.md](docs/teams-integration.md) 检查重定向 URI 是否完全一致、是否允许公共客户端流、是否添加了 `User.Read` 与 `Calendars.Read` 委托权限、本地端口 53682 是否被占用。若单位要求管理员同意，请联系管理员或改用 ICS。

**Q：Graph 同步后部分会议没有 Teams 链接？**
A：Microsoft Graph 对部分个人账户、转发会议或非 Teams 在线会议可能不返回 `onlineMeeting.joinUrl`。可以在会议详情中手动补充，或使用包含 Teams 链接的 ICS / 手动添加。

**Q：安装时提示“未知发布者”？**
A：安装包未进行代码签名，这是预期行为。请核对 Releases 页面的文件来源；企业环境可自行用内部证书重签，或从源码构建。

**Q：应用在录制中崩溃 / 被强制关闭怎么办？**
A：录音在点击“结束并生成纪要”后才写入磁盘；异常退出时当前录音不会保留，会议会在下次启动时标记为“处理异常”，可重新录制。处理阶段（保存录音之后）中断则不会丢失录音，重启后会议详情会显示“录音已保存”，可点击“重试处理”。

**Q：数据存在哪里？如何备份或迁移？**
A：`%APPDATA%\TeMates\data\`（设置页可打开）。备份整个目录即可保留会议记录、录音与配置；其中包含加密密钥材料，请妥善保管，不要上传到公开仓库或发给不可信的人。

**Q：支持 macOS / Linux 吗？**
A：代码与打包配置保留了 macOS / Linux 目标，但当前版本主要针对 Windows 验证；系统音频回环在不同系统上的支持程度不同（macOS 需要 13+ 且依赖虚拟音频驱动场景更复杂，Linux 取决于 PipeWire/PulseAudio），未纳入本次验证范围。欢迎提交适配 PR。

## 从源码运行与开发

环境要求：Node.js 22+（推荐 22 LTS）、npm 10+、Git；可选 Python 3.10+（仅本机 faster-whisper）。

```bash
git clone https://github.com/MagicTokenKing/TeMates.git
cd TeMates

# 安装依赖（Electron 二进制下载较慢时，可使用镜像，例如：
#   ELECTRON_MIRROR=https://registry.npmmirror.com/-/binary/electron/ ELECTRON_CUSTOM_DIR=45.8.2 npm install）
npm install

# 开发模式：编译主进程 + 启动 Vite + Electron
npm run dev

# 仅运行已构建版本
npm run build
npm start

# 单元测试
npm test

# 构建 Windows NSIS 安装包（输出到 release/）
npm run dist
```

开发与调试技巧：

- 使用独立数据目录启动，避免污染真实会议数据：

  ```powershell
  $env:TEMATES_DATA_DIR = "D:\temp\temates-dev-data"
  npm start
  ```

- 生成演示数据与 README 截图：

  ```bash
  node scripts/seed-demo.mjs .electron-test-data/demo
  node scripts/capture-screenshots.mjs
  ```

- 重新生成应用图标（`build/icon.png` / `build/icon.ico`）：

  ```bash
  node scripts/make-icon.mjs
  ```

- 设置环境变量 `TEMATES_DEVTOOLS=1` 可在启动时自动打开开发者工具。
- `npm run dist` 若在受限网络下下载 NSIS 工具失败，可设置 `ELECTRON_BUILDER_BINARIES_MIRROR=https://registry.npmmirror.com/-/binary/electron-builder-binaries/`；`package.json` 已通过 `electronDist` 复用已安装的 Electron，避免重复下载。

## 项目结构

```text
TeMates/
├─ electron/                     # Electron 主进程（TypeScript，编译为 CommonJS）
│  ├─ main.ts                    # 窗口、权限、媒体回放捕获、IPC 注册、单实例锁
│  ├─ preload.ts                 # contextBridge 白名单 API（window.temates）
│  ├─ lib/store.ts               # 原子写入的 JSON 文件存储
│  ├─ lib/secrets.ts             # safeStorage 加密封装
│  ├─ services/settings.ts       # 设置、密钥、预设草稿解析
│  ├─ services/ai.ts             # Chat Completions、audio/transcriptions、本机转写桥
│  ├─ services/meetings.ts       # 会议 CRUD、录音保存、处理流水线、日历合并
│  └─ integrations/              # ICS 解析（node-ical）与 Microsoft Graph OAuth
├─ shared/                       # 主进程与渲染进程共享的纯逻辑
│  ├─ types.ts                   # 类型与 window.temates 接口
│  ├─ defaults.ts                # LLM / ASR 预设与默认值
│  ├─ format.ts                  # 时间、时长、日期格式化
│  └─ minutes.ts                 # 转写解析、提示词、纪要规范化、基础提取、Markdown 导出
├─ src/                          # React 19 渲染进程
│  ├─ App.tsx, main.tsx, styles.css
│  ├─ lib/                       # IPC 封装、全局状态、录音引擎 RecordingEngine
│  ├─ components/                # 侧边栏、徽标、弹窗、音频播放器等
│  └─ pages/                     # 工作台、会议记录、会议详情、录音室、设置
├─ python/                       # 可选本机 faster-whisper 桥接脚本
├─ tests/                        # Vitest 单元测试（42 项）
├─ scripts/                      # 图标生成、演示数据、截图脚本
├─ docs/                         # Teams 集成教程、隐私说明、截图
├─ build/                        # 应用图标资源
├─ .github/workflows/ci.yml      # Windows CI：测试 + 类型检查 + 构建
├─ LICENSE                       # MIT
└─ package.json
```

## 测试与验证

仓库包含 **42 项 Vitest 单元测试**（`npm test`），覆盖：

- 转写文本解析（时间戳、发言人、续行、纯文本合并）
- 基础提取（负责人 / 截止时间 / 优先级 / 问题句过滤 / 不编造内容）
- LLM 输出规范化与异常兜底
- Markdown 导出（表格转义、模式标注、空列表说明）
- ICS 解析（RRULE 展开、EXDATE、取消与全天事件过滤、参会人、Teams 链接 HTML 实体解码）
- Microsoft Graph 日期解析与事件转换
- 设置与密钥（不向渲染进程暴露 Key、留空保持、显式清除、数值边界、持久化）
- 本机模型导入（对话模型与语音模型的来源解析、语音模型列表过滤与中文名清理、密钥加密、模型保留与目录持久化）
- 演示数据隔离（启动时将带演示标记的记录从真实会议中分离并备份；会议列表与详情接口对演示记录不可见）

此外，在 **Windows 11 + Electron 45.8.2** 上使用 Playwright 驱动真实应用做了端到端冒烟验证（Chromium 模拟媒体设备 + 本地 Mock OpenAI 兼容服务）：

- 双轨采集（系统回环 + 麦克风）、暂停 / 继续、计时准确性
- 每 8 秒生成实时分片、24 段转写与合并音频落盘
- 结束后自动保存 → 生成结构化纪要 → 进入详情页 → 复制 Markdown（剪贴板回读校验）
- 导入带时间戳与发言人的转写并生成纪要
- 手动添加会议并出现在列表
- 初始界面无示例：向数据目录写入 6 条演示记录后正常启动，会议列表与接口返回均为 0 条，演示记录已备份、界面无任何演示文字；输入框不再包含示例内容
- 紧凑窗口与迷你录制：默认 1180 × 760；开始录制后自动变为 380 × 112 置顶迷你条，可暂停 / 继续 / 展开 / 收起 / 结束，停止后窗口恢复原大小与位置；默认与最小 1020 × 660 窗口下各页面均无横向溢出
- 本机模型服务：AI 纪要从真实本机配置读取 45 个模型并测试连接成功；语音转写读取到 3 个语音模型（语音识别 / 语音识别 · AI / 语音听写）且测试连接成功；Mock 服务分别验证“导入 → 切换模型 → 测试连接 → 保存 → 生成纪要”和“本机语音模型导入 → 实时分片转写 → 保存 → 生成纪要”全流程，界面文案不出现底层接入字样

**未包含在本仓库自动化验证中的部分**：真实第三方 ASR / LLM 账号调用、真实 Microsoft Entra 应用与 Graph 登录（需要你的租户与凭据）、真实 Teams 通话中的系统声音回环效果（受声卡、耳机、蓝牙与 Windows 音频设置影响）、NSIS 安装包在全新机器上的安装体验。这些部分需要结合你的实际环境验证；如遇问题欢迎提交 Issue 并附上应用内错误提示（请勿包含 API Key 或会议机密内容）。

## 路线图与贡献

计划中的方向（欢迎认领）：

- 转写文本在线编辑与说话人重命名 / 手动合并
- 更多导出格式（DOCX / PDF，遵循中文宋体 + 英文 Times New Roman 排版）
- 术语表 / 热词提示，提升人名、项目代号与专业术语识别率
- 待办勾选状态持久化、跨会议按负责人聚合
- 更聪明的增量重试与超长会议分段摘要
- macOS / Linux 音频适配与打包
- 英文界面与英文纪要

贡献流程：Fork → 创建分支 → 保持改动聚焦并补充测试 → 确保 `npm test` 与 `npm run build` 通过 → 提交 Pull Request。提交前请确认没有把真实 API Key、会议录音或 `%APPDATA%\TeMates` 下的数据带入仓库。

## License

本项目基于 [MIT License](LICENSE) 开源。

TeMates 与 Microsoft、Microsoft Teams、Outlook 无关联，亦未获得 Microsoft 背书；“Microsoft Teams”是其各自权利人的商标。使用本项目录制会议时，请自行确保符合适用法律、劳动合同与组织合规要求。
