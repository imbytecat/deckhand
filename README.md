# Deckhand 卡组

自托管的玩卡助手：信用卡和手机卡集中管理。信用卡的账单、消费、年费和权益，手机号的保号、余额和套餐，都在一处。每个账户独立登录，数据保存在你自己部署的服务器上。

## 功能

- **信用卡**：按真实比例渲染卡面，提供 11 种主题，也可以上传自己的图片，或从内置的卡面挑选器中搜索并选择一张真实卡面。支持 Visa、Mastercard、银联、American Express、JCB、Discover 和 Diners Club 的标识。常用地区带旗帜一键选择，其他地区按中英文名或代码搜索；地区会自动带出结算币种，外币账户用 chip 添加。
- **手机卡**：实体卡和 eSIM 都能记。号码框前面是地区旗帜和国家代码：输入 + 开头的号码会自动切换地区，也可以点旗子按中英文名、代码或区号搜索，地区会带出余额币种。运营商图标按名称搜索，服务器第一次取到的图标会存成本地文件，之后不再依赖图标库；没有合适的就用地区旗帜。
  - **保号规则**有四种通用写法，都可以设宽限期：无需保号；按周期扣费（每月或每 N 天，从余额或信用卡扣）；定期使用（多久内要有一次使用、充值或买套餐，可以选哪些算数，例如只认买套餐）；有效期制（充值延长有效期，可按固定天数自动推算）。常见写法一键套用，字段都能再改。
  - 记下充值、套餐、使用和余额后，会推算当前余额、下次扣费和保号截止日：从余额扣费时，余额不够的那一期就是截止日，补充值后从当天重新起算。截止前两周开始在总览提醒，过了截止日在宽限期内继续提醒；漫游套餐快到期也会提醒。
  - 用信用卡付的充值和套餐会同时记成那张卡的消费，两边保持一致。号码可以关联收验证码的信用卡和其他账户，卡片页也能看到哪些号码在给它收验证码，换号或停用前心里有数。
- **权益**分三类，各有对应的交互：
  - **可用额度**：用一次少一次，例如贵宾厅 6 次/年、每月 $10 打车额度。按自然月/季/半年/年或用卡年度自动重置，也支持"每月 2 次、每年最多 6 次"这样的双层上限。可以一键记录使用。
  - **达标任务**：例如年费刷免、首刷礼。根据关联卡片的消费记录自动统计笔数和金额，支持"单笔至少"门槛，个别交易可以排除，也可以手动补记。
  - **保障与服务**：例如道路救援、航延险，只保存条款和使用方式。
  - 多张卡可以共享同一份额度；总览按紧急程度提醒即将清零的额度和快截止的任务。
- **消费**：原币和入账金额分开记录。外币消费按消费日的参考汇率（Frankfurter）折算，也可以填写账单上的实际入账金额，系统会反推出精确汇率。
- **账单**：根据账单日和还款规则（固定日或账单日后 N 天）自动推算还款日。出账后，记录过账单或本期有消费的卡会提示录入：可以一键按本期已记录的消费合计记账（多币种卡按币种分别记），也可以修改金额后再记。
- **年费**（在卡片页的「年费」视图）：年费日提醒、刷免进度、每年的处理结果（已减免、已缴纳、积分抵扣）。刷免任务可以设为「达成后免除年费」，标记兑现时自动把对应的年费记为已减免。卡片详情按用卡年度估算权益价值，并和年费对比。
- **模板**：把一张卡的资料和全部权益存为模板，添加同款卡时一并创建。模板可以导入和导出 JSON。
- **分账**（在设置里开启）：添加成员，把副卡或代付的消费整笔或部分金额划给对方，可以在消费页批量划分；记录对方的还款，按币种查看谁还欠你多少，多还或提前还的部分会抵扣之后的分账。被划走的消费仍计入这张卡的刷免进度。成员可以关联到对方的账号：生成一个邀请链接（7 天内有效，只能用一次，可以顺便发到对方邮箱），对方打开链接、登录或注册后接受，就能在自己的账号里只读查看你划给 TA 的消费（说明、日期、金额、哪张卡）、还款和待还金额；看不到你给 TA 起的名字、还款备注和你的其他数据。任何一方都可以解除关联。是否关联只看链接，不看邮箱是否相同，因为注册时不会验证邮箱。
- **API**：用 API 密钥从快捷指令、脚本或其他记账工具推送消费，按 `ref` 去重，详见下文。
- **账户**：在设置里修改密码（其他设备会随之退出登录），或删除账户及其全部数据。密码只由本人设置：忘记密码时用一次性链接重置（配置邮件后在登录页自助获取，1 小时内有效；否则由管理员生成），用后其他设备退出登录。
- **管理后台**：首次打开站点时创建的账户是管理员。管理员在主界面和普通用户一样，从头像菜单进入独立的管理后台：
  - **概览**：用户数、近 30 天登录、数据库大小，上线检查（站点地址、邮件、注册、HTTPS 与安全 Cookie），版本、运行时长，以及「下载备份」（数据库快照和全部图片打成一个 .tar.gz，服务运行时也能安全下载）。
  - **用户**：新建账户、授权或取消管理员、重置密码、删除用户。管理员只看到账户本身（邮箱、角色、最近一次登录），看不到任何人的卡片、消费等数据。新建账户和重置密码都只生成一次性链接（分别 3 天、24 小时内有效），有邮件时直接发给对方，否则由管理员转交；管理员始终看不到也设不了别人的密码。系统始终保留至少一位管理员。
  - **站点**：站点地址和公开注册开关。公开注册默认关闭：其他人通过管理员新建的账户或分账邀请链接加入。
  - **邮件**：发信方式和测试邮件。
- **邮件**：支持 SMTP（SSL/TLS、STARTTLS 或不加密，不加密时不允许发送密码）和 [Cloudflare Email Service](https://developers.cloudflare.com/email-service/)（走 HTTPS 接口，服务器无法连接外网 SMTP 端口时也能用）。用于找回密码、管理员重置、新建用户和分账邀请；不配置也能用，链接改由人工转交。SMTP 密码和 API Token 只写不读，不会再返回给浏览器。

## 技术栈

前端使用 React 19、TypeScript 7、Vite 8、Tailwind CSS 4 和 shadcn/ui（Base UI，Rhea 风格），配合 TanStack Router/Query、React Hook Form + Zod、date-fns、Vitest 和 oxlint。卡组织标识来自 [react-svg-credit-card-payment-icons](https://github.com/marcovoliveira/react-svg-credit-card-payment-icons)。

后端是 Go 单二进制，内嵌前端，用 SQLite（modernc，无 CGO）存储，bcrypt 存密码，用 HttpOnly Cookie 维持会话。币种代码和小数位由 `web/src/data/currencies.json` 定义（现行 ISO 4217），可选地区和当地币种由 `web/src/data/regions.json` 定义（ISO 3166-1），前后端共用这两份表，金额换算的取整规则在两端完全一致。

手机号的解析和格式化用 [libphonenumber-js](https://github.com/catamphetamine/libphonenumber-js)。地区旗帜是 [country-flag-icons](https://github.com/catamphetamine/country-flag-icons)（MIT）的 SVG，每面旗帜单独打包成一个静态文件，用到时才加载。

运营商图标来自 [NekokoLPA/operator-icons](https://github.com/NekokoLPA/operator-icons)（[NekokoLPA](https://github.com/iebb/NekokoLPA2) 用的同一套图标）：搜索某个地区的运营商时，服务器从 operator-icons.pages.dev 拉取该地区的目录存进数据库（一天后更新），图标第一次被请求时存成本地文件，所以搜索过的地区、显示过的图标在图标库连不上时照常可用。卡面挑选器搜索 [CardArt](https://cardart.cc/)，同样由服务器中转：选中的设计只下载一次，服务端裁剪压缩后存成本地文件。浏览器只访问本站。这两处内容都没有声明许可证，所以不随本项目分发。

图片存在 `DECKHAND_DB` 同级的 `images/` 目录里，数据里只保存路径：卡面按文件内容的 SHA-256 命名，同一张图只存一份；运营商图标在 `images/carriers/` 下。图片写入后不再修改或删除，换卡面、删卡片、删账户都不会删文件，因为同一个文件可能还有别的卡片在用。一张卡面一两百 KB，留下的量很小。卡面用 [imaging](https://github.com/disintegration/imaging) 和 [webp](https://github.com/gen2brain/webp)（libwebp 的 WASM 构建，无需 CGO）处理：按卡片比例居中裁剪、缩放到 1024 宽、编码成 WebP；超过 5000 万像素的图片不接受。

## 代码结构

- `cmd/deckhand`：命令行入口，启动服务以及服务器上的管理命令。
- `internal/wallet`：每个账户的数据结构和完整校验；`internal/store`：SQLite 连接和迁移；`internal/server`：HTTP 接口、会话和权限；`internal/fx`、`internal/mail`、`internal/carriers`、`internal/cardart`、`internal/media`：汇率、邮件、运营商图标、卡面库和图片文件。
- `web/src/app`：路由、页面外壳和编辑弹窗；`components`：通用组件；`domain`：不依赖界面的业务逻辑（账期、权益进度、保号推算、分账等）及其测试；`features/<模块>`：各模块的页面和表单；`hooks`、`lib`：通用的 Hook 和工具。

## 本地开发

Node、pnpm、Go 和 GoReleaser 由 mise 管理。首次使用时先运行 `mise trust`。

```sh
mise install
mise run setup
mise run dev
```

打开 <http://localhost:5173>，注册账户即可开始使用。

## 数据

每个账户的数据是一份 JSON（`schema: 3`），存在 `wallets` 表里。写入时须带上当前版本（`If-Match`），服务端会完整校验后再保存：币种必须属于对应卡片，权益类型和计数必须匹配，使用记录不能超出有效期，手机卡记录引用的卡片和消费必须存在。不通过时，错误信息会用界面上的说法指出是哪一项的哪个字段，例如「信用卡「HSBC Elite」的发卡地区无效」；文字长度按字数计算，和输入框一致。

表结构用 [goose](https://github.com/pressly/goose) 迁移管理，迁移文件在 `internal/store/migrations`，随二进制内置，启动时自动执行。数据库由其他版本的 Deckhand 创建、结构版本超出程序所知时，程序拒绝启动，不会带着对不上的表结构运行。

数据库内容（包括邮件设置里的密码）可由服务器管理员读取。请限制数据目录及备份的访问权限。

- **备份**：管理后台的「下载备份」得到一个 `.tar.gz`，里面是数据库快照 `deckhand.db` 和 `images/` 目录，服务运行时也能下载。也可以停止服务后复制整个数据目录；不要直接复制正在运行的数据库。
- **恢复**：停止服务，把备份解压到一个空目录（`tar -xzf deckhand-<时间>.tar.gz -C <新目录>`），把 `DECKHAND_DB` 指向其中的 `deckhand.db` 再启动。不要解压进旧的数据目录：残留的 `deckhand.db-wal` 会和恢复出的数据库混在一起。

## API

在「设置 → API」创建密钥后，可以从快捷指令、脚本或其他记账工具推送消费。密钥只在创建时显示一次，服务器只保存哈希，可以随时撤销。请求头带 `Authorization: Bearer <密钥>`，正文为 JSON：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/expenses` | 记一笔消费。新建返回 201，重复的 `ref` 返回已有记录（200） |
| GET | `/api/v1/cards` | 列出卡片（ID、银行、卡名、尾号、结算币种） |
| GET | `/api/v1/expenses?from=&to=&card=` | 按日期和卡片查询消费 |
| DELETE | `/api/v1/expenses/{id}` | 删除一笔消费 |

消费字段：`card`（卡片 ID 或卡号后四位）、`amount`、`name` 必填。`currency` 默认取卡片的主结算币种，`account` 是入账币种。外币消费可以用 `settled` 填账单上的入账金额，不填就按当天参考汇率折算。`date` 接受 `YYYY-MM-DD` 或带时区的时间，默认今天。`ref` 是外部唯一编号，调用方重试时不会重复记账。开启分账后可以用 `person`（成员名字或 ID）把这笔消费整笔划给成员。正文里拼错或多余的字段会被拒绝。

```sh
curl -X POST https://你的域名/api/v1/expenses \
  -H "Authorization: Bearer dh_…" \
  -H "Content-Type: application/json" \
  -d '{"card":"8821","amount":"128.50","name":"星巴克","ref":"sms-20261128-001"}'
```

密钥请当作密码保管。API 按客户端地址限流，每分钟 120 次。

## 部署

```sh
mise run build
mise run start
```

生产二进制内置前端，同一端口同时提供页面和 `/api`。部署时持久化并备份整个数据目录（数据库和 `images/`），并放在 HTTPS 反向代理之后。

请求按客户端地址限流，每分钟：登录和注册合计 30 次；改密码、删除账户、找回密码、下载备份、邀请等敏感操作合计 30 次；搜索卡面和运营商、选卡面、上传图片合计 60 次；卡面预览和运营商图标合计 600 次；API 120 次。同一邮箱每分钟最多收到一封重置邮件。放在反向代理之后时，把 `DECKHAND_TRUSTED_PROXY` 设为代理的地址，限流才按真实客户端计算（取 `X-Forwarded-For` 里最右边那个不属于代理的地址）；不设置时，所有请求都算作代理这一个地址。

- 服务器需要访问外网：参考汇率来自 Frankfurter，运营商图标来自 operator-icons.pages.dev，卡面来自 cardart.cc。汇率按币种存在数据库里，取不到新汇率时用存下的；运营商目录存在数据库里，图标取了就存成文件；卡面只在挑选时下载，选中后就是本地文件。所以这三处连不上时，已经用过的数据照常可用，只是搜不到新的。
- `GET /healthz` 检查服务和数据库，正常时返回 200，可用于容器或进程管理器的健康检查。
- 收到 SIGINT/SIGTERM 时会先处理完进行中的请求再退出。
- 所有响应带有安全响应头：严格的 Content-Security-Policy（不允许外部脚本和 eval）、禁止被嵌入框架、`nosniff` 和同源 Referrer；设置 `DECKHAND_SECURE_COOKIE=1` 时还会发送 HSTS。
- 日志是 `log/slog` 结构化文本，输出到标准错误。

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| DECKHAND_ADDR | 127.0.0.1:8080 | 监听地址 |
| DECKHAND_DB | data/deckhand.db | SQLite 文件路径；卡面和运营商图标存在同一目录下的 `images/` |
| DECKHAND_SECURE_COOKIE | 未设置 | 在 HTTPS 反向代理之后设为 1：Cookie 只走 HTTPS，并发送 HSTS |
| DECKHAND_TRUSTED_PROXY | 未设置 | 反向代理的地址或网段，逗号分隔，例如 `127.0.0.1` 或 `10.0.0.0/8`；设置后按 `X-Forwarded-For` 里的客户端地址限流 |

部署后先打开站点创建管理员账户（在此之前，任何能访问站点的人都可以抢先创建，所以请尽快完成）。然后从头像菜单进入管理后台，按「概览」里的上线检查逐项设置：在「站点」填写站点地址（邮件里的链接指向这里，不取自请求头），在「邮件」选择发信方式：

- **SMTP**：服务器、端口、加密方式、用户名和密码。常见组合是 465 + SSL/TLS 或 587 + STARTTLS。
- **Cloudflare**：先在 Cloudflare 控制台的 Email Service 里添加并验证发信域名，再创建带有「Email Sending: Edit」权限的 API Token，填写账户 ID 和 Token。发件地址须属于已验证的域名。

没有配置邮件时，管理员在「用户」里重置密码或新建账户会得到一个一次性链接，需要自己转交。管理员本人忘了密码或失去了管理员身份，可以在服务器上（使用同一个 `DECKHAND_DB`）运行：

```sh
./deckhand reset-password user@example.com   # 输出 1 小时内有效的重置链接
./deckhand make-admin user@example.com       # 把账户设为管理员
```

## 下载与发布

在 [GitHub Releases](https://github.com/imbytecat/deckhand/releases) 下载对应平台的压缩包，用 `checksums.txt` 校验后运行 `./deckhand`（Windows 为 `deckhand.exe`），然后打开 <http://localhost:8080>。

向 main 推送或提交 PR 时，GitHub Actions 会运行测试和生产构建。推送 `v` 开头的标签后，GoReleaser 会构建六个平台的包并发布。本地可以用 `mise exec -- goreleaser release --snapshot --clean` 验证。

## 验证

`mise run test` 依次运行 `go vet`、staticcheck、Go 测试、Vitest、TypeScript 检查、oxlint 和 knip（查找未使用的文件、导出和依赖）；`mise run build` 验证生产构建。
