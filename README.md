# 我的双语字幕 (Bilingual Captions)

面向桌面版 Chrome 的 YouTube 英中双语字幕扩展（Manifest V3）。扩展在保留视频原有英文 CC 轨道的基础上，调用 Chrome 内置的端侧 `Translator` API 在本地生成中文字幕，并将英文与中文合并在同一字幕框内同步展示。

![YouTube 播放器双语字幕界面示意图](docs/assets/preview.svg)

## 背景与解决的问题

YouTube 原生播放器每次仅能展示单一语言字幕轨道，开启自动翻译后会直接替换掉英文原文。常见的第三方双语字幕扩展通常依赖外部翻译接口、账号登录或云端服务转发，且在面对 YouTube 自动生成字幕的逐词滚动输出时，容易出现中文译文随单词追加而反复跳动的问题。

本扩展针对上述场景做了三项取舍：

- **端侧本地翻译**：直接使用 Chrome 138 及以上版本提供的本地 `Translator` 接口完成英译中，无需配置 API 密钥，也不向第三方服务器发送字幕文本。
- **双模式字幕读取**：优先解析播放器自身已加载的时间轴数据以获得完整句子和逐词时间点；当时间轴不可用时自动退回屏幕字幕防抖聚合模式，避免逐词刷屏导致译文闪烁。
- **最小注入面**：仅在 `www.youtube.com` 播放页运行隔离世界内容脚本，不申请额外浏览器权限，不篡改播放器内部方法。

## 核心功能与工作机制

- **时间轴解析与预翻译**：`track.js` 通过 `PerformanceObserver` 监听页面内已发生的同源 `/api/timedtext` 英文轨道请求（兼容 JSON 与 XML 响应格式），利用二分查找定位当前时间片，并在下一句开始前 9 秒内提前触发本地翻译。
- **逐词进度下划线**：当字幕轨道包含分词时间偏移时，英文行按真实时间戳移动当前词下划线；当轨道仅提供整句起止时间时，按句子时长比例估算下划线位置。
- **屏幕 DOM 防抖回退**：若视频时间轴过期、为空或格式受限，`captions.js` 改为读取 `.ytp-caption-segment` 渲染文本，在文本稳定 450 毫秒或累计等待达 1800 毫秒后冻结为单段短句，待译文就绪后将英中两行在同一帧内同步替换。
- **自适应字号与字体分离**：通过 `ResizeObserver` 按播放器宽度动态计算字幕字号（范围 16px 至 42px）。英文行使用随扩展打包的 `Nunito` 可变字体，中文行使用系统衬线字体。
- **会话级内存缓存**：单视频播放期间维护上限为 300 条的译文内存缓存，拖动进度条回看时可直接命中；切换视频或关闭双语时自动释放翻译会话与缓存。

## 安全与权限边界

- **零扩展特权声明**：`manifest.json` 未声明 `permissions`、`host_permissions` 或后台 `service_worker`。
- **内容脚本作用域受限**：脚本与样式仅匹配 `https://www.youtube.com/*`，且实际逻辑仅在路径为 `/watch` 且存在 `#movie_player` 时挂载控件；`Nunito.ttf` 仅向 `https://www.youtube.com/*` 暴露为 Web 可访问资源。
- **无主世界原型劫持**：扩展运行于 Chrome 扩展隔离世界（Isolated World），不覆盖页面 `fetch`、`XMLHttpRequest` 或 YouTube 播放器对象方法。
- **无数据外发**：字幕内容仅在本地内存与浏览器内置 `Translator` 模型之间传递，仅首次初始化语言包时由 Chrome 浏览器自身按需下载官方英中翻译模型。

## 环境要求

- 桌面版 Google Chrome 138 或更高版本，且操作系统与硬件支持 Chrome 本地英中翻译组件。
- 访问页面为 `https://www.youtube.com/watch` 播放页，且目标视频提供英文人工字幕或英文自动字幕。不含英文轨道的视频不在本扩展支持范围内（扩展输入源为字幕文本而非音频识别）。

## 安装与使用

### 加载扩展

1. 从仓库 Releases 页面下载构建好的 ZIP 压缩包并解压到本地固定目录，或直接克隆本仓库（仓库根目录即包含 `manifest.json`）：
   ```bash
   git clone <repo-url>
   ```
2. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角的“开发者模式”。
3. 点击左上角“加载已解压的扩展程序”，选择解压后的目录或克隆下来的仓库根目录。

### 开启双语字幕

1. 打开或刷新任意含英文字幕的 YouTube 视频页（`www.youtube.com/watch`）。
2. 在 YouTube 播放器底部设置中选择英文字幕并开启 CC，确认播放器原本能正常显示英文。
3. 点击视频画面右上方的“开启双语”按钮。首次使用时 Chrome 可能提示下载英中语言包，按钮会显示下载百分比进度。
4. 启动完成后，原播放器字幕会自动隐藏，底部居中展示英上中下的双语字幕框；鼠标移出播放器且控制栏自动隐藏时，右上角按钮会同步隐去，移入播放器即可看到“关闭双语”按钮。

## 本地校验与打包

开发调试可直接加载仓库根目录，无需编译步骤。如需生成仅包含扩展运行时文件的纯净分发 ZIP 包，可在仓库根目录执行相对路径打包脚本：

```powershell
powershell -ExecutionPolicy Bypass -File ./scripts/pack.ps1
```

脚本会校验 `manifest.json` 及其引用的脚本、样式、字体和图标文件完整性，并在相对目录 `dist/` 下生成 `bilingual-captions-v<版本号>.zip`，自动排除 `docs/`、`scripts/`、`.github/` 等非运行时文件。

## 常见问题排查

- **播放器右上角未出现按钮**：确认当前地址为 `https://www.youtube.com/watch?v=...`（非首页预览、Shorts 或嵌入式页面），并在加载或更新扩展后刷新视频页。
- **按钮提示“请开启英文 CC”**：播放器底部 CC 按钮处于关闭状态，先点击播放器原生 CC 按钮开启英文字幕即可恢复。
- **开启后暂未显示字幕**：确认播放器字幕语言已选为英文而非其他语种；处于片头静音片段或广告播放期间（`ad-showing`）字幕框保持隐藏属于正常行为。
- **提示“本地翻译未启动，点此重试”**：将鼠标悬停在按钮上可查看浏览器返回的具体错误信息。常见原因为 Chrome 版本低于 138、设备策略禁用了端侧模型下载，或首次拉取语言包时网络连接中断。排查后点击按钮即可重试。

## 目录结构

```text
.
├── manifest.json       # Chrome Manifest V3 扩展清单
├── track.js            # 同源 timedtext 英文轨道观测与时间轴解析
├── captions.js         # 本地 Translator 会话管理、防抖回退与双语渲染
├── captions.css        # 切换按钮与双语字幕框排版样式
├── Nunito.ttf          # 英文行内置可变字体
├── Nunito-OFL.txt      # Nunito 字体 SIL OFL 1.1 许可文本
├── README.txt          # 随分发压缩包附带的纯文本简要说明
├── icons/              # 16/24/32/48/128 多尺寸扩展图标
├── docs/assets/        # 文档界面示意图资源
├── scripts/pack.ps1    # 相对路径完整性校验与纯净 ZIP 打包脚本
└── .github/workflows/  # GitHub Actions 语法检查与标签自动发版配置
```

## 许可证

- 本项目源码基于 [MIT License](LICENSE) 开源。
- 随项目分发的 `Nunito.ttf` 字体版权归 The Nunito Project Authors 所有，遵循 SIL Open Font License 1.1 协议，详见 [Nunito-OFL.txt](Nunito-OFL.txt)。
