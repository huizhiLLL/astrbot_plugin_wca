# 拍照查公式维护说明

## 运行要求

只需要 `requirements.txt` 中的 Python 依赖（aiohttp、Pillow），不需要 Node.js、npm、TypeScript 编译器或本地识别内核。

## 数据流与边界

`main.py` 注册过滤器，`services/wca_photo.py` 读取引用图片并控制单并发。正文“公式”可附带引用作者的 QQ 艾特，数字展开只接受对本机器人查询结果的引用。结果按平台实例、机器人、群或私聊隔离，同群其他用户可以引用展开。QQ OneBot 使用发送回执中的消息 ID 关联缓存，不在聊天中显示查询标识。其他适配器目前只返回首选公式，不显示数字展开提示；后续适配须取得可靠的发送消息 ID，不可仅凭相同正文关联查询。

编号回复入口以优先级 10 注册，直接发送全部结果页后停止事件传播，避免同一数字再触发打乱等普通命令。不要在发送前停止事件，也不要把该入口改回只依赖默认优先级的生成器。

`clients/cuberoot_photo_api.py` 将原图以 `POST https://api.cuberoot.me/v1/alg/photo` 上传，`Content-Type` 按文件头识别为 JPEG、PNG 或 WebP，不传 `sets` 或项目参数，由接口自动判断魔方项目（二阶、三阶、四阶）和适用公式集。识别在 CubeRoot 服务端完成，返回的公式、备选公式和识别状态沿用原有结果模型。

各项目的公式集与前提：

- 三阶：PLL、OLL、CMLL、COLL、ELL、ZBLL、OLLCP、1LLL，默认标准配色、前两层已复原。
- 二阶：Ortega OLL/PBL、CLL、EG1、EG2；接口先按底面同色识别，未命中时自动改按底面三格同色识别，对应 TCLL±、TEG2+、LS1–LS9。
- 四阶：仅支持底下三层已复原且存在 PLL 特殊情况的 OLL Parity、PLL Parity。

结果按各项目公式集顺序展示，引用结果发送编号同样适用于二阶和四阶。

接口限制单张 1 MiB、单边 4096 像素、1600 万像素，并限制每个 IP 每分钟 10 次。插件读取图片的上限保持 8 MiB；超过 1 MiB 时在本地用 Pillow 按 EXIF 校正方向、转成 sRGB 并压缩为 JPEG 后上传，不做本地识别；超过 4096 像素或 1600 万像素仍直接拒绝。图片会发送到 CubeRoot 公共接口。

请求超时 20 秒，接口返回 400/415 映射为图片无效，413 映射为图片过大，429 映射为查询人数过多，其他非 200 或网络异常映射为暂时不可用。

查询结果只放内存，最多 100 条，30 分钟失效，插件重载不保留。

## 验证

```sh
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

测试全部使用 HTTP 替身，不访问真实接口；真实平台的图片拉取和消息发送仍需在 AstrBot 中验收。
