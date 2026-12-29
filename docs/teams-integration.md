# 连接 Microsoft Teams 日历

TeMates 不向 Teams 注入机器人，也不需要 Teams 管理员权限。它通过两种**只读**方式读取你的 Teams / Outlook 日历，把会议主题、时间、参会人和 Teams 入会链接同步到本地；录音本身由 TeMates 在会议进行时采集系统声音与本机麦克风完成。

两种方式任选其一，也可以同时配置（同一场会议可能出现两条来源不同的日程，建议只保留一种）。

| 方式 | 是否需要 Azure 应用 | 适用场景 | 能拿到 Teams 入会链接 |
| --- | --- | --- | --- |
| Microsoft Graph（推荐） | 需要，免费注册 | Microsoft 365 工作/学校账户、个人 Microsoft 账户 | 通常可以 |
| Outlook ICS 订阅 | 不需要 | 不想注册应用、单位允许发布日历 | 取决于日历事件描述中是否包含 Teams 链接 |

> 如果你只需要临时记录一场会，完全不必配置日历：直接使用“开始录制 / 快速会议”，或在“会议记录 → 添加会议”中手动填写主题与入会链接即可。

---

## 方式一：Microsoft Graph 日历（推荐）

TeMates 使用 OAuth 2.0 授权码 + PKCE 流程，公共客户端，不需要客户端密钥。所需委托权限只有：

- `User.Read`：读取登录用户的基本资料（显示名称）。
- `Calendars.Read`：只读读取日历事件。
- `offline_access`：获取刷新令牌，避免每次启动都要重新登录。

### 1. 注册 Azure 应用

1. 使用工作/学校账户或个人 Microsoft 账户登录 [Azure 门户](https://portal.azure.com/) 或 [Microsoft Entra 管理中心](https://entra.microsoft.com/)。
2. 进入 **应用注册（App registrations）** → **新注册（New registration）**。
3. 填写：
   - **名称**：`TeMates`（任意）。
   - **受支持的账户类型**：
     - 希望同时支持工作/学校账户与个人账户：选择“任何组织目录中的账户和个人 Microsoft 账户”。
     - 只使用单位账户：选择“仅此组织目录中的账户”。
   - **重定向 URI**：平台选择 **移动和桌面应用程序（Mobile and desktop applications）** 或 **公共客户端/本机**，填写：

     ```text
     http://localhost:53682/callback
     ```

4. 点击 **注册**，在应用概览页记录：
   - **应用程序（客户端）ID** → 填入 TeMates 的“Azure 应用（客户端）ID”。
   - **目录（租户）ID** → 填入 TeMates 的“租户 ID”；多租户/个人账户也可保留 `common`，仅单位账户可填 `organizations` 或具体租户 ID。

### 2. 允许公共客户端流

1. 打开刚注册的应用 → **身份验证（Authentication）**。
2. 确认“重定向 URI”中已存在 `http://localhost:53682/callback`（类型为“移动和桌面应用程序”）。
3. 将 **允许公共客户端流（Allow public client flows）** 设为 **是**，保存。
4. 不需要创建客户端密码或证书。

### 3. 添加 Microsoft Graph 委托权限

1. 打开 **API 权限（API permissions）** → **添加权限** → **Microsoft Graph** → **委托的权限**。
2. 添加：
   - `openid`、`profile`、`email`、`offline_access`（登录与刷新令牌所需，通常默认已有 User.Read 和 offline_access）
   - `User.Read`
   - `Calendars.Read`
3. 如果单位要求管理员同意，点击 **代表组织授予管理员同意**；否则首次登录时由用户本人同意即可。

### 4. 在 TeMates 中连接

1. 打开 TeMates → **设置 → Microsoft Teams 日历**。
2. 填写“Azure 应用（客户端）ID”和“租户 ID”，点击 **保存设置**。
3. 点击 **连接 Microsoft 账户**，系统浏览器会打开 Microsoft 登录页；登录并同意权限。
4. 浏览器显示“Microsoft 账户已连接”后，回到 TeMates。应用会自动读取 **过去 2 天到未来 30 天** 的日历事件，并新增到“会议记录”。
5. 之后可以随时在设置中点击 **立即同步日历**，或在工作台点击 **同步 Teams 日历**。

连接信息与令牌保存在本机数据目录的 `graph-tokens.json` 中，令牌经操作系统凭据加密（Windows DPAPI）后存储；点击“断开连接”会清除令牌，但不会删除已经同步到本地的会议记录。

### 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `AADSTS50011`：重定向 URI 不匹配 | Azure 应用中登记的重定向 URI 必须与 `http://localhost:53682/callback` 完全一致（注意是 `http`、端口 53682、路径 `/callback`）。 |
| `AADSTS65001` / 需要管理员同意 | 让租户管理员在 Azure 应用中授予管理员同意，或在“API 权限”中确认已添加 `Calendars.Read`。 |
| 本地回调端口 53682 被占用 | 关闭占用该端口的程序后重试；这是本机回环地址，不会暴露到局域网。 |
| 登录超时（5 分钟） | 重新点击“连接 Microsoft 账户”，在浏览器中完成登录即可。 |
| 连接成功但某些会议没有“打开 Teams 会议”按钮 | 该事件在 Graph 中没有返回 `onlineMeeting.joinUrl`（例如个人账户日程、转发的会议、非 Teams 会议）。可复制 Teams 入会链接，在会议的“编辑”中手动补充；或改用 ICS / 手动添加。 |
| 个人 Microsoft 账户没有日历数据 | 个人账户的 `Calendars.Read` 通常可用，但 `onlineMeeting` 链接可能不完整；建议测试后决定是否改用 ICS。 |
| 同步后会议重复 | Graph 与 ICS 同时配置时，两种来源的同一会议会被视为两条日程；只保留一种同步方式即可。 |
| 想停止同步 | 在设置中点击“断开连接”（Graph）或清空 ICS 地址并保存。已录制/已生成的会议不会被自动删除。 |

---

## 方式二：Outlook ICS 日历订阅（无需 Azure 应用）

1. 用浏览器打开 [Outlook 网页版](https://outlook.office.com/calendar/)。
2. 点击右上角 **设置（齿轮）** → **日历** → **共享日历（Shared calendars）**。
3. 在 **发布日历（Publish a calendar）** 中选择要发布的日历，权限选择 **可查看全部详细信息（Can view all details）**，点击 **发布**。
4. 复制生成的 **ICS 链接**（通常以 `https://outlook.office365.com/owa/calendar/.../calendar.ics` 开头）。
5. 在 TeMates **设置 → Microsoft Teams 日历 → Outlook ICS 日历订阅** 中粘贴链接，点击 **保存并同步**。

说明与限制：

- ICS 订阅是只读的，TeMates 只读取 **过去 2 天到未来 30 天** 的事件。
- 周期性会议会自动展开，`EXDATE` 与取消（`STATUS:CANCELLED`）的事件会被排除；全天事件（假期、备忘）会被跳过。
- 只有在事件描述、位置或扩展字段中包含 `https://teams.microsoft.com/...`、`https://teams.live.com/...` 或 `https://teams.microsoft.us/...` 链接时，TeMates 才能识别出 Teams 入会链接。
- 发布日历的更新不是实时的，Outlook 可能需要一段时间才会把修改写入 ICS；部分单位的管理员会禁用日历发布。这时请使用 Microsoft Graph 或手动添加。
- 复制的订阅链接相当于“可查看日历的凭据”，请勿分享给他人；不再使用时在 Outlook 中取消发布即可。

---

## TeMates 如何使用这些会议

- 同步得到的已安排会议会出现在 **会议记录** 列表中（按开始时间倒序）；在工作台的 **常用入口 → 会议记录** 也可以进入该列表。
- 在已安排会议的卡片上点击 **开始录制**，或在会议详情页点击 **进入录音室**，录音室会自动关联这场会议；在录音室中点击 **打开 Teams 会议** 即可用系统默认浏览器/Teams 入会。确认 Teams 正在通过默认扬声器/耳机播放声音后，勾选录音许可并点击 **开始录制**。
- 已安排会议在开始录制前会保持“已安排”状态；开始录制后，TeMates 会清空该会议旧的文字稿并重新记录；已经生成纪要的会议不会在日历同步时被覆盖。
- 日历同步只更新仍为“已安排”的会议；已录制、处理中或已生成纪要的会议保持原样。
- 工作台不再展示“下一场会议”卡片；日历同步入口保留在工作台右上角（**同步 Teams 日历** / **连接 Teams 日历**）和设置页。
