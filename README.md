# Pixel 模型合并显示 · DSH 插件

在输入框模型菜单和 `/model` 中，将 `pixel-codex`、`pixel-codex-subscription`、`pixel-api` 归入一个 Pixel 分组。同名模型标注来源，不更改路由、默认模型、凭据或会话。

**兼容 DSH Desktop 0.2.2-rc.5。** 该插件复用固定版本的官方选择器；不建议在其他版本上强制安装。

## 安装与更新

打开 [GitHub Releases](https://github.com/X1039538408/dsh-pixel-model-grouping/releases)，在 DSH「插件 → 添加插件」中输入对应版本的 `.tgz` 附件链接（不要选 GitHub 自动生成的 Source code 下载）。首次安装或更新都使用相同插件包名，可直接覆盖，无需先卸载。安装后刷新界面。需要回退时停用此分组插件即可，不要停用 Pixel 适配器。

更新是手动触发的，不会把未经验证的 `main` 分支自动装入 DSH。

## 构建与发布

需要 Node.js 24、npm 和 tar。运行 `npm run build && npm test && npm pack --ignore-scripts`。构建校验上游 npm 安装包的 SHA-256，再应用显示补丁；发布包包含上游 MIT 许可。生成的 `selector/client.js` 和 `selector/LICENSE` 不单独维护。

发布新版本时，提高 `package.json` 的版本号并合入 `main`，在 Actions 手动运行 **Publish plugin**。工作流通过测试后发布对应 `v<version>` 的安装包及 SHA-256，不覆盖既有发布。
