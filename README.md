# LifeRecordor需求文档

## 开发动机
这是一款人生记忆录制器。
每天两点一线， 每天朝9晚8， 这样重复的日子太多了， 对生活留下的记忆点太少了, 所以对于每次出游或者每次非重复的记忆点需要格外重视, 记录下来, 让生活留下更多丰富度

## 初步想法
1. 先开发一个网页, 以谷歌地球的形式进入, 去过的地方(以城市为单位)钉上标记, 点击该标记则进入记忆时刻空间的页面.
2. 新页面依然以谷歌地球标记附近的地图为主要背景, 添加出游路线/出游相册/出游开销/出游视频/出游素材等展览墙, 其每部分都可以单独进入单独会议
3. 美化: 网页不能太简单,一块一块的, 而是各个模块之间多采用渐变色过度

## 桌面打包

本项目已补充 Electron 桌面打包配置，可生成 Windows 与 macOS 可执行文件。

本地开发：

```bash
npm install
npm start
```

本地打包：

```bash
ELECTRON_CACHE=.cache/electron ELECTRON_BUILDER_CACHE=.cache/electron-builder npm run pack
ELECTRON_CACHE=.cache/electron ELECTRON_BUILDER_CACHE=.cache/electron-builder npm run dist:win
npm run dist:mac
```

说明：

- `npm run pack` 用于先验证桌面壳能否成功打包
- Windows 安装包/便携版输出到 `dist/`
- macOS 的 `.dmg/.zip` 需要在 macOS 机器上执行打包命令
- 在 Linux / WSL 下建议显式设置 `ELECTRON_CACHE` 和 `ELECTRON_BUILDER_CACHE`
- 仓库内已提供 GitHub Actions 工作流，可在 Windows/macOS runner 上自动产出构建物
