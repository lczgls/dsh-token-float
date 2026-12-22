# dsh-token-float · 侧边栏实时 token / 金额读数

一个纯本地的 DeepSeek Harness 客户端插件：在**侧边栏底部、头像和名字上方**固定显示当前会话的 token 累计与估算金额，点一下展开明细。

它按 DeepSeek 官方峰谷价、分模型计价；通过宿主账号服务读**真实余额**（浏览器里不放任何 key）；按日把花费落到磁盘；把每一轮标成「消耗中 / 本机执行 / 不消耗」；并且自带一页设置。没有任何遥测，它新增的 HTTP 只有一条需要宿主鉴权的本地路由。

![侧边栏读数：折叠行与展开明细](assets/sidebar.png)

<sub>新会话的初始状态（还没用量所以是 0）；余额和账号昵称已打码。</sub>

```
● 消耗中                    10.70M ¥3.00      ← 正在调模型，在烧 token
● 本机执行                  10.70M ¥3.00      ← 本轮在跑，但只在跑本地工具/命令
○ 不消耗                    10.70M ¥3.00      ← 空闲
```

左边是**消耗状态标记**，三态：

| 标记 | 含义 | 判定 |
|---|---|---|
| `● 消耗中`（蓝、呼吸） | 正在跟模型对话，token 在涨 | 本轮在跑，且最近 2 分钟内 token 用量或上下文压力有更新 |
| `● 本机执行`（灰） | 本轮在跑，但没在调模型 | 本轮在跑，但 2 分钟内没有任何用量/上下文变化（工具、命令、读写文件） |
| `○ 不消耗`（空心圈） | 空闲 | 本轮已结束 |

> 为什么是「2 分钟内没有变化」而不是更精确的「正在流式输出」：浏览器侧能拿到的信号只有 `tokenUsage` / `contextPressure` 投影和会话的 running 状态，**没有「模型请求正在飞」的标志**。一次模型请求开始时上下文压力会变一次、回答落地时用量会变一次，中间长时间思考/流式输出可能没有新帧。所以规则是「最近有模型活动就算消耗中」，静默超过 2 分钟才判为本机执行——这样跑本地长任务（比如十几分钟的翻译脚本）会正确落到「本机执行」，而普通问答全程保持「消耗中」。两个常量在 `client.js` 顶部：`BURN_WINDOW_MS`（阈值）和 tick 间隔（15s 重算一次）。

展开后（数据实时，随对话增长）：

```
本会话                                消耗中
    输入·未命中         0.50M · ¥1.00
    输入·缓存命中     10.00M · ¥0.40
    缓存写入               0 · ¥0.00
    输出               0.20M · ¥1.60
    合计              10.70M · ¥3.00
    今日已用                 ¥12.50
    余额                     ¥20.00
    上一轮                    ¥0.25
    上下文      12% · 125.0k/1.05M
    峰谷   高峰价 · 距谷价 48m · V4.1 Flash
    价目表              估算，非账单
```

## 计价：按 DeepSeek 官方峰谷价，而不是一套拍脑袋的固定价

参考 [`MeteorNOX/DeepSeek-Balance-Whale-Widget`](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget) 的价目表重做：**DeepSeek 是峰谷价，而且按模型分档**。之前用一套固定单价（¥2 / ¥0.2 / ¥8）把所有 token 都按同一个价算，谷价时段会贵好几倍。

| 模型 | 时段 | 缓存命中 | 缓存未命中 | 输出 |
|---|---|---|---|---|
| `deepseek-flash`（V4.1 Flash） | 谷价 | 0.02 | 1 | 4 |
| | 高峰 | 0.04 | 2 | 8 |
| `deepseek-v4-pro`（V4 Pro） | 谷价 | 0.15 | 4.5 | 13.5 |
| | 高峰 | 0.30 | 9.0 | 27.0 |

单位：元 / 百万 token。**高峰 = 周一至周五 09:00–12:00、14:00–18:00（北京时间），且不含中国法定节假日；其余时间（含周末、调休上班的周末与法定节假日全天）都是谷价（半价）。** 与官方定价页 `api-docs.deepseek.com/zh-cn/quick_start/pricing/` 对齐。价目表在 `client.js` 顶部的 `PRICING`，官方调价改这里即可；法定节假日名单在 `client.js` 与 `recalc.mjs` 各有一份 `WORKDAY_HOLIDAYS`（2026/2027，每年国务院公布后同步一次）。

几处实现上的取舍：

- **峰谷拆分优先问宿主，拿不到才退回增量估算。** 装了 `dsh-context` 时，它发布的 `contextTimeline.cost` 已经把 token 按「这次请求实际发生在哪个时段」分进 `peak` / `off` 两个桶，这里直接按桶乘对应时段单价——跨越 12:00 / 14:00 / 18:00 的会话不会再被整段算成同一档。没有这个投影、或者它的折叠还落后于 `tokenUsage` 的实时汇总时，退回原来的增量计价：每次投影推来新用量就按「此刻所处时段」记一笔，页面打开前已有的历史按打开时的时段一次性定价。**已知偏差**：`dsh-context` 分桶只按周末/时段、不认中国法定节假日，所以节假日工作日的 09:00–12:00 / 14:00–18:00 里，「本会话」这一栏会按高峰价高估（「今日已用」由 `recalc.mjs` 自己算，不受影响）。
- **单价始终是本地的 `PRICING` 表（CNY）**，宿主那份美元报价不参与计算，所以金额口径和以前一样，只是峰谷归属更准。
- **模型档位**优先看宿主实际计费了哪些模型（`peak/off` 桶按 model 分组）；一个会话里换过模型时显示占比最大的那个，后面标 `+1`。宿主没有这份数据时退回 `modelSelection` 投影（`deepseek-flash` / `deepseek-v4-pro`）。
- **「今日已用」= 今天的会话日志 × 峰谷价，由宿主重算**（1.3.3 起）：浏览器不再累加、也不再上报，只 `GET` 宿主算好的数。1.3.5 起彻底删掉 1.2.x 那套「每会话已记账边界」（`localStorage` 的 `seen`）本地兜底——宿主不可用时显示最后一次拿到的数，**绝不在页面里累加**。1.3.6 修正了重算公式：`inputTokens` 本身就是未命中输入（不再多减 `cacheReadTokens`），并补上 `compaction/summary` 调用的用量与法定节假日谷价。为什么改、怎么算、怎么手动重算，见下文「今日已用由宿主从会话日志重算」。
- **「上一轮」**：会话从「生成中」转为空闲时，结算这一轮新增的金额。
- 需要别的价（第三方中转、自定义模型）可在「价目表 → 改手动」里填单价并选 CNY/USD；默认「跟随内置」。

## 数据来源

| 显示项 | 来源 | 说明 |
|---|---|---|
| token 明细 | `tokenUsage` 会话投影 | Host 侧 `@deepseek-ai/dsh-token-meter` 折叠整份会话日志得到的 `uncachedInputTokens / cacheReadTokens / cacheWriteTokens / outputTokens`，与界面底部状态栏的 `358M tok` 同一份数据 |
| 上下文 | `contextPressure` 投影 | `projectedTokens / contextWindow`，下一轮请求的提示词规模占模型窗口的比例 |
| 峰谷拆分 | `contextTimeline.cost` 投影（`dsh-context`） | `{ [provider]: { [model]: { peak?, off? } } }`，每个桶是 `{ uncached, cacheRead, cacheWrite, output }`，由 Host 折叠会话日志时按请求实际时段分桶（不认法定节假日）。只有桶内总量不小于 `tokenUsage` 汇总时才采用，避免长回合里折叠落后把读数冻住 |
| 模型档位 | `modelSelection` 投影 | `next ?? lastUsed` 的 `model` 字段；有峰谷拆分时改由桶的 model 键决定 |
| 运行状态 | `uiSession.sessionStatus` | 生成中圆点变蓝、标题显示「生成中」 |
| 余额 | `remote.account.getBalance` | Host 账号服务直连 DeepSeek 账号，浏览器不碰 key；返回 `{status:'ready', value:[{currency, balance}], bonusWallets:[…]}`，未登录为 `null`。60s 刷新一次 |
| 金额 | 本地 `PRICING` 表 | 峰谷归属取自宿主（有就用），单价永远是本地 CNY 表；见上 |

## 余额：真余额，不是估的

`余额` 一行来自 Host 的账号服务，跟 DeepSeek 网页上看到的那个数一致（含赠金时右侧标 `含赠金 ¥x`）：

```js
const account = ctx.remote.account                                   // 客户端注入 remote / remote.account
const result = await account.getBalance({ version, locale, timezoneOffsetSeconds })
// { ok: true, value: { status: 'ready', value: [{currency:'CNY', balance:'5.13'}], bonusWallets: [...] } }
```

要点：

- **不发 HTTP、不存储或读取 API key**。宿主本来就持有登录凭据，客户端只是请它去问一次。
- 60s 一次，展开/折叠都刷新；失败时保留上一次的数字，未登录或上游失败则置空（不显示假余额）。
- 币种跟返回结果走（有 `CNY` 就用 `CNY`，否则 `USD`），不写死。

## 「今日已用」由宿主从会话日志重算（1.3.3 起，1.3.5 起无客户端兜底）

1.3.2 及以前，「今日已用」是**浏览器累加、再 POST 回磁盘**的。这套做法连续出过三次虚高：

1. 页面首次加载时投影还是空的，空白帧被当成「已观测 0 元」，下一帧的全量用量就被算成「今天刚花的钱」；
2. 跨天再打开几天前的老会话，把「边界以来的全部增长」一次性记进今天；
3. 多标签 / 多设备各自记账再 `Math.max` 合并，只增不减——一个虚高值会一直顶在那里，任何修复都压不回去。

1.3.3 改成**宿主权威**：账本只由 Host 侧从会话日志重算并**覆盖**，客户端只读，不再写。1.3.5 把客户端残留的本地累加逻辑（`seen` 边界、`book/markSeen`）也整段删掉了：`day.cost` 只接受 Host 的权威应答（`authoritative: true`），Host 不可用时保留上次已知值。根因是 DSH 0.3.0 删除了 `connection.requestRejection`，旧 `index.js` 的 Host 路由一律 500，客户端便悄悄退回本地累加，把今天的 7 元多记成 32 元——所以这一层兜底本身就是隐患，不再保留。

```
GET  /dsh-token-float-api/ledger   → { ok, authoritative: true, days: { "2026-11-29": 1.98, … } }
POST /dsh-token-float-api/ledger   → { ok, authoritative: true, days }   ← 兼容旧页面，上报被忽略
```

- **数据源**：`~/.dsh/sessions/<workspace>/<session>/session.v4.jsonl.zstd` 里每一条 `assistant/message` **和** `compaction/summary` 记录（只有这两类记录带 `usage`；上下文压缩摘要同样按 token 计费）。这个文件是**多帧追加**的 zstd 流，Node 自带的流式解压和一次性的 `zstdDecompressSync` 都只解第一帧（随后抛 `ZSTD_error_prefix_unknown`）；`recalc.mjs` 按 zstd magic（`0x28B52FFD`）切帧后逐帧解压，15 个文件约 2 秒。
- **口径**：DSH 的四个用量桶互不重叠——`inputTokens` 就是**缓存未命中**输入，`cacheReadTokens` 是命中，`cacheWriteTokens` 是缓存写（DeepSeek 目前恒为 0，若出现则按未命中价计，官方无单独档位），`outputTokens` 已含 reasoning token。**未命中 = `inputTokens`，不能再减 `cacheReadTokens`**（1.3.5 及以前多减了一次，导致账本系统性少算约 13%）。价格用 `client.js` 的 `PRICING`（flash 谷 0.02/1/4、峰 0.04/2/8；pro 谷 0.15/4.5/13.5、峰 0.3/9/27，元/百万 token），按每条记录的 `time`（结算时刻，与 `dsh-context` 一致）判断北京时间峰谷（工作日 09:00–12:00、14:00–18:00 为峰，法定节假日与周末全天为谷）。模型名含 `pro` 按 pro 计，其余按 flash；`compaction/summary` 的模型在 `data.model`，`assistant/message` 在 `data.message.source.model`。
- **写入**：直接覆盖当天数字，不再 `Math.max`；今天的日期无条件写（安静的一天就是 0）。原子写（`.recalc.tmp` + rename），其他日期原样保留。
- **触发**：`GET` 请求时按 30 秒节流 `spawn` 一次重算（`child_process.spawn` + `unref()`，不阻塞这次请求，读到的可能是上一次的结果，15 秒内下一次 `GET` 就追上）。也可以手动或定时跑：

  ```bash
  node ~/.dsh/profiles/web/plugins/dsh-token-float/recalc.mjs --days 2
  node ~/.dsh/profiles/web/plugins/dsh-token-float/recalc.mjs --days 11 --dry   # 只看不写
  node ~/.dsh/profiles/web/plugins/dsh-token-float/recalc.mjs --since 2026-11-03   # 从某天起重算（回填历史）
  ```

  参数：`--days N`（重算最近 N 天，默认 2；配 `--since` 时自动覆盖到 `--since` 指定的那天）、`--since YYYY-MM-DD`（按北京日期起算）、`--dry`（只打印）、`--loop --interval S`（常驻，每 S 秒重算）、`--file <path>`（换账本路径）、`--quiet`。

- **兜底定时**（可选；装了 1.3.3 的 Host 后 `GET` 已经会触发，只有页面关着时才需要）：

  ```bash
  * * * * * /usr/bin/node ~/.dsh/profiles/web/plugins/dsh-token-float/recalc.mjs --days 2 --quiet >> ~/.dsh/dsh-token-float/recalc.log 2>&1
  ```

- **客户端**：每 15 秒 `GET` 一次，拿到就以它为准（连更低的值也采纳）；不再 `POST`。`GET` 失败 / 返回非 `authoritative` 时保留上次缓存的数字，**不退回本地估算**——本地估算只用于「本会话」那一栏的实时数字。旧版留下的 `seen` 键不再读取。
- **升级注意**：`index.js` 是新版才算「宿主权威」。老 Host 的 `GET` 只读文件、不重算，装完要**重启一次 DSH**（见下文「安装」第 3 步）。
- 这是**「按本机观测」的账**：只统计这台机器日志里的量，不是 DeepSeek 账单；和真余额对得上是因为价目表同样按官方峰谷价。多台机器共用同一个 `~/.dsh` 时，日志目录并入即合并。

## 安装

前提：已经装好 DeepSeek Harness，并且知道自己的 **profile 目录**在哪（插件都装在这里）：

- Linux / macOS：`~/.dsh/profiles/<profile>/`，Web 服务一般是 `web`
- Windows：`%USERPROFILE%\.dsh\profiles\<profile>\`，桌面版一般是 `desktop`

不知道是哪个，就看 `~/.dsh/profiles/` 下哪个目录里有 `package.json` 和 `cordis.patch.yml`，或者看正在用的那个有没有 `node_modules`。

> 兼容性：1.3.4 起适配 DSH 0.3.0 —— `uiSession.sessionStatus` 在 0.3.0 是需要显式注入的独立服务，`client.js` 的 `inject` 已声明 `uiSession.sessionStatus`（不声明的话 0.3.0 下读数会静默不出现）。1.3.5 起再补一处：DSH 0.3.0 删掉了 `connection.requestRejection`，Host 路由改由 `WebRoute` 默认的 `auth: 'required'` 鉴权，`index.js` 不再调用该方法（旧版 Host 的 `requestRejection` 仍兼容），否则账本路由 500、页面只能退回本地估算。1.3.6 为计费口径修正（未命中输入不再多减缓存命中、补计 `compaction/summary`、加入 2026/2027 法定节假日谷价），并新增 `recalc.mjs --since` 回填历史。1.3.7 新增「穷鬼模式」：开启后峰价时段自动暂停运行、拦截新输入，谷价时段自动恢复。1.3.8 把开关放到侧边栏底部，并在峰价点发送时弹出确认框：取消保留草稿，确定则放行本次运行（按峰价计费）。

### 1. 放进 profile（不用 pnpm，手搓链接最省事）

```bash
PROFILE=~/.dsh/profiles/web          # ← 换成你自己的 profile 目录

git clone https://github.com/lczgls/dsh-token-float.git "$PROFILE/plugins/dsh-token-float"
mkdir -p "$PROFILE/node_modules"
ln -sfn ../plugins/dsh-token-float "$PROFILE/node_modules/dsh-token-float"
```

Windows（PowerShell，管理员或开发者模式）：

```powershell
$profile_dir = "$env:USERPROFILE\.dsh\profiles\desktop"   # ← 换成你自己的
git clone https://github.com/lczgls/dsh-token-float.git "$profile_dir\plugins\dsh-token-float"
New-Item -ItemType Directory -Force "$profile_dir\node_modules" | Out-Null
New-Item -ItemType Junction -Path "$profile_dir\node_modules\dsh-token-float" -Target "$profile_dir\plugins\dsh-token-float"
```

### 2. 登记到 profile 的 `package.json`

两处都要加（`bundles` 里的名字必须和目录名一致）：

```jsonc
{
  "dependencies": {
    "dsh-token-float": "link:./plugins/dsh-token-float"
  },
  "dsh": {
    "profile": {
      "bundles": [ "…原有的…", "dsh-token-float" ]
    }
  }
}
```

### 3. 重启 DSH

`index.js` 里的账本路由要宿主启动时才注册，所以**第一次装完必须重启一次**。

### 4. 确认装上了

「设置 → 插件」里应该出现 **dsh-token-float**，状态 **Running**、`1 total · 1 running`，点进去有自己的设置页；侧边栏底部头像上方多出一行读数。

### 装不上时先看这几条

- **插件页标 Problem / "declares no bundle"**：说明 profile 的 `dsh.profile.bundles` 里没写 `dsh-token-float`。
- **页面上什么都没有**：`node_modules/dsh-token-float` 的符号链接没建对（`ls -l` 看它是不是指向 `plugins/dsh-token-float`），或者 profile 选错了。
- **读数出现但一直是 0**：正常，新会话还没有用量；发一句话就会动。
- **别在 profile 的 `cordis.patch.yml` 里再写 `insert`**：插件包自带 `cordis.patch.yml`，两处都写会插进两行。

## 装好之后它在哪

插件本体在 profile 里（本仓库就是这份代码的副本）：

```
~/.dsh/profiles/web/plugins/dsh-token-float/
├── package.json     # dsh.bundle（插件清单）+ dsh.client（platform=web，client 入口）
├── cordis.patch.yml # 自带 patch：把 id=token-float 这一行插进插件树
├── index.js         # Host 半侧：账本路由 + 触发重算
├── recalc.mjs       # Host 半侧：解会话日志 zstd、按峰谷价算每日花费、覆盖账本
├── client.js        # 浏览器半侧：读数 + 明细面板 + 余额 + 只读账本 + 设置页
└── README.md
```

**它是一个「组合包」（bundle），所以出现在「设置 → 插件」列表里、能被开关和卸载**：

```jsonc
// package.json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },   // ← 有这句才算可管理的插件包
  "client": { "platform": "web", "inject": [ … ] }
}
```

```yaml
# cordis.patch.yml（包自带）
- insert:
    - id: token-float
      name: dsh-token-float
```

profile 的 `package.json` 里把它列进 `dsh.profile.bundles` 即可，**不用**再往 profile 的 `cordis.patch.yml` 里手写 `insert` 行（那是普通插件的装法；两者都写会插进两行）。关掉：在插件页把开关关掉，或从 `bundles` 里删掉这个名字。

> 踩过的坑：只写 `insert` 不声明 `dsh.bundle` 时，插件照样能跑，但插件页会标 **Problem / "This package declares no bundle, so it cannot be managed as a plugin."**，而且没有开关。

## 设置页：调价不用再展开面板

「设置 → 插件 → dsh-token-float」有一页自己的配置，和侧边栏共用同一份设置（`localStorage` 的 `dsh.token-float.settings.v3`），**改完侧边栏立刻跟着变**，不用刷新：

- **计价方式**：跟随内置价目表 / 手动单价（切到手动才出现下面几项）
- **四项单价**（未命中 / 命中 / 缓存写 / 输出，单位：元每百万 token）与**币种** ¥ CNY / $ USD
- **默认展开明细**：侧边栏那行进来就展开
- **恢复默认**

实现就是挂一个 keyed 槽位：

```js
ctx.slots.inject("plugins.bundle.config", () =>
  ctx.slots.register({
    name: "plugins.bundle.config",
    key: "dsh-token-float",   // ← 必须是包名；keyed 槽位传 id 会让整个 web entry 起不来
    locale: NS,
    label: () => t_row("title")
  }, PluginConfig))
```

组件收到 `props.view === "summary"`（摘要）或 `"page"`（完整设置区）。

## 穷鬼模式：峰价时段暂停 + 发送前确认

侧边栏底部（头像/账号行上方）多了一行 **「穷鬼模式」** 开关（窄屏只显示开关），设置页最下方也保留同款开关和状态文字。按 DeepSeek 峰谷时段（北京时间工作日 09:00–12:00、14:00–18:00，法定节假日与周末全天谷价，见 `isPeakMs`）工作：

- **峰价时段**：正在运行的会话会被取消并记住续跑标记（最长 10 秒内生效），不会继续消耗峰价 token。
- **峰价时段点发送**：输入框仍可正常输入；点发送后弹出确认框，显示当前为峰价、当前档位和距离切到谷价的倒计时。
  - 点 **「取消」**（或 Esc / 点遮罩）：关闭弹窗，保留草稿和附件，不发送，不请求 Host。
  - 点 **「确定发送」**：先向 Host 请求放行本次运行（`POST /dsh-token-float-api/poor-allow`），成功后关闭弹窗并重放这次提交；本轮运行（含本轮后续所有 step）按峰价放行，不改全局开关。
  - Host 放行失败（500、404 表示 Host 还没重启、`allowed: false`、网络异常）时弹窗保留并显示错误，不发送消息，草稿不丢。
- **谷价时段**（或关掉开关）：不弹窗，直接发送；之前被拦截/暂存的运行自动恢复或放回队列。
- **开关是全局的**，保存在 `~/.dsh/dsh-token-float/poor-mode.json`（`{ "enabled": boolean }`），Host 是唯一权威；前端只镜像开关。侧边栏与设置页的开关都走同一 Host 接口。
- 仅影响「什么时候允许调模型」，不改变计价口径；对非 DeepSeek 模型按同一峰谷时段处理。

Host 端路由（与账本路由同一个前缀、同一道鉴权）：

```
GET  /dsh-token-float-api/poor-mode               → { ok, enabled, peak }
POST /dsh-token-float-api/poor-mode { enabled }    → 持久化开关并立即生效
POST /dsh-token-float-api/poor-allow { sessionId } → { ok, sessionId, allowed: true, expiresAt, enabled, peak }
```

放行票据（`poor.allow`）按会话 id 保存在 Host 内存：有效期 10 分钟、单会话最多 20 次（每次带新消息的 step 消耗 1 次，无消息的 step 只要有剩余票据就放行）；`turn/end` 释放运行标记；关闭开关、进入谷价或插件卸载时清空全部票据。

实现上，Host 侧监听 `agent/pre-step`：峰价时先检查该会话有没有有效票据，有就 `next()` 放行；没有则把这一步认领的消息存进 `poor.parked` 并返回 `{ kind: "reject" }`（turn 以 blocked 结束、不会发起任何模型请求）。`agent/status` 回到 idle 且已在谷价时把暂存消息放回 inbox 并调用 `followup` 唤醒；定时器每 10 秒检查一次，峰价到来时 `cancel({ kind: 'hook' }, { keepInbox: true })` 停掉没有票据的运行中 agent，谷价到来时恢复。绕过前端弹窗的入口（自动续跑、队列、定时任务）仍会被 Host 在 pre-step 拦下，等谷价恢复。前端弹窗通过 `shell.overlay` 呈现、通过 `conversation.input.left` 槽拿到会话 id 并包装 `shell.submit`。改动状态后**需要刷新页面**；Host 侧代码改动需重启 DSH。

## 改代码之后怎么生效

宿主按 Loader 说明符缓存已加载插件的包元数据，**保存 `client.js` 不会自动换上新 bundle**。可靠做法是刷新页面（`Ctrl+R`）；只改 `cordis.patch.yml` 会重排插件树，但 bundle 内容仍可能沿用缓存，同样以刷新页面为准。

两侧不一样：

| 改了 | 生效方式 |
|---|---|
| `client.js`（界面、读数、计价、余额、账本同步、设置页） | 刷新页面即可，不用重启 |
| `package.json`（`dsh.bundle` / `dsh.client.inject`） | 宿主在启动时读包元数据；改完刷新页面，若不生效就重启 DSH |
| `cordis.patch.yml`（包自带的清单） | 同上 |
| `index.js` / `recalc.mjs`（账本路由与重算） | 要重启 DSH 宿主；没重启时老 Host 的 `GET` 只读不重算，读数会停在最后一次写入值（客户端只显示上次已知的 Host 数字，不再本地累加） |

> 从「profile 手写 insert」迁到「bundle 自带 patch」之后，插件页里那一行要等宿主**重启一次**才变成 **Running**：新增的 loader 行在启动时才真正启用。重建后实测重启即恢复（`Components: 1 total · 1 running`），同时侧边栏读数、余额、账本路由三项一起生效。

## 实现要点

- 挂在 `sidebar.footer.action` 槽位：该槽位就是侧边栏 `footArea` 里、`settingsArea`（头像那一行）上方的容器，所以读数是「固定」在那里、不随对话滚动。
- **文案跟随应用语言**：读 `ctx.locale.getLocale().active` 并订阅 `locale/change`，切换界面语言时这行会跟着变。**不要**用 `document.documentElement.lang` 或 `navigator.language` 做判断——语言包初始化前它们是 `en`，会把人骗成英文（这是个坑）；`<html lang>` 只作为兜底。
- 侧边栏收成 56px 窄条时（槽位传入 `wide === false`），只显示金额。
- 颜色用 DSH 自己的设计令牌（`--dsw-alias-label-primary/secondary`、`--dsw-alias-state-business-primary`、`--dsw-alias-border-l3`），跟随主题。
- 没有新增任何模型可见内容（工具、提示词、上下文）——插件对模型完全不存在。
- 只新增了一条 Host 路由 `/dsh-token-float-api/ledger`，走 `webServer.register`，鉴权交给 DSH `WebRoute` 默认的 `auth: 'required'`（与 DSH 自己的接口同一道身份边界；0.3.0 已删除 `connection.requestRejection`，旧 Host 上仍会兼容调用）；写盘目标是 `~/.dsh/dsh-token-float/ledger.json`，原子写（临时文件 + rename）。
