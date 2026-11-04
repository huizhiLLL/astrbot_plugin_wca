# 拍照查公式维护说明

## 运行要求

AstrBot 服务器需要 Node.js 22+，以及 `requirements.txt` 声明的 Python 依赖。仓库包含构建好的 `photo_runtime/worker.cjs`，部署时不需要 npm、TypeScript 编译器或 CubeRoot 源仓库。`photo_node_path` 默认使用 PATH 中的 `node`，也可指定可执行文件绝对路径。

这是同机子进程方案，没有额外 HTTP 识别服务。图片仅在服务器解码、识别，后台联网只更新公开公式库。首次查询也可直接使用随包快照。

## 数据流与边界

`main.py` 注册过滤器，`services/wca_photo.py` 读取引用图片并控制单并发。正文“公式”可附带引用作者的 QQ 艾特，数字展开只接受对本机器人查询结果的引用。结果按平台实例、机器人、群或私聊隔离，同群其他用户可以引用展开。QQ OneBot 使用发送回执中的消息 ID 关联缓存，不在聊天中显示查询标识。其他适配器目前只返回首选公式，不显示数字展开提示；后续适配须取得可靠的发送消息 ID，不可仅凭相同正文关联查询。

编号回复入口以优先级 10 注册，直接发送全部结果页后停止事件传播，避免同一数字再触发打乱等普通命令。不要在发送前停止事件，也不要把该入口改回只依赖默认优先级的结果生成器。

`core/photo_runner.py` 先启动独立 Pillow 解码进程，按 EXIF 校正方向、按 ICC 转为 sRGB，再把原尺寸 RGBA 交给 Node.js。内核原有的面积缩图、定位、颜色识别、状态补全、公式检索和模拟验证保持不变；CMLL、OH-CMLL 合并、AUF 和类别排序都沿用上游实现。

解码限时 10 秒，Node.js 计算限时 20 秒、V8 堆上限 96 MiB；这不是进程总内存上限。Linux 解码进程另设 320 MiB 地址空间上限和较低调度优先级。两阶段顺序执行，超时、取消和关闭均回收子进程。输入上限为 8 MiB、4096 像素边长、1600 万像素，只接受静态 JPEG、PNG、WebP；Node.js 输出上限为 2 MiB。

临时目录位于插件数据目录 `photo_temp/`，每次请求结束清理。查询结果只放内存，最多 100 条，30 分钟失效，插件重载不保留。

`clients/photo_catalogs.py` 默认读 `assets/photo_catalogs.json`，有合法缓存时读插件数据目录的 `photo_catalogs.json`。查询后最多每天后台刷新一次，失败退避一小时；并发下载两套，全部九套成功且通过结构检查后原子替换缓存。上游公式内容、首选顺序可能随完整刷新而变化。

## 构建与验证

开发环境安装 Node.js 22+，然后执行：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build:photo
python -m pip install -r requirements.txt
node tests/check_photo_logic.mjs
python -m unittest discover -s tests -v
python -m unittest test_rank_label -v
```

`tests/check_photo_logic.mjs` 对不同状态及四种 AUF 模拟验解，并覆盖 CMLL 的 M 层例外、ELL、复原态和多候选共同验证。Python 测试覆盖真实 PNG 解码到公式的完整链路、错误和进程回收、后台更新及聊天引用缓存。服务测试使用框架替身，真实平台的图片拉取和消息发送仍需在 AstrBot 中验收。

CI 在 Linux 的 Node.js 22、Python 3.12 环境重建并核对生成物，同时运行上述测试。打包后必须能脱离 `node_modules` 和 CubeRoot checkout 完成查询。

## 更新上游

上游固定提交、许可与第三方归属见 `third_party/cuberoot/NOTICE.md`。更新内核时检查原始依赖闭包和行为差异，不用 Python 重新实现识别规则；替换源码后运行构建，同步提交 worker、源文件校验和、回归用例与来源记录。

随包公式库的日期、来源及 SHA256 在 `assets/photo_catalogs_manifest.json`。更新快照时保留 API 数组顺序和 `source`，同步更新 manifest；校验失败时不要只修改测试中的预期哈希。
