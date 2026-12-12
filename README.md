# <img src="./icon.svg" width="44" height="44" alt="" align="absmiddle"> Pixel model grouping for DSH Desktop

适用 **DeepSeek Harness 0.2.2-rc.5**。合并显示 Pixel 模型，点击余额查看房间、缓存命中率与费用，并可前往官方充值页。优先显示本地用量，60 秒内重复打开复用账单，回复结束后刷新。

## 已合并至 Pixel 1.0 · 旧版仅供回退

新用户请只安装 [Pixel 主包 1.0.0](https://github.com/X1039538408/dsh-pixel-codex-subscription/releases/tag/v1.0.0)，无需安装本仓库的扩展。

已装双包：先在插件管理停用整个 `dsh-pixel-model-grouping` 并刷新，确认官方菜单恢复，再原位更新主包并刷新。请保留主包，不要逐个启停内部模块。回退时先恢复主包 0.8.2 并刷新，再按原状启用本扩展。

Legacy only. Disable this bundle and refresh before updating the main Pixel adapter to 1.0.

## 旧版 0.8.2 + 0.3.2 安装说明

1. 下载 [主插件 0.8.2](https://github.com/X1039538408/dsh-pixel-codex-subscription/releases/tag/v0.8.2) 和 [分组与钱包 0.3.2](https://github.com/X1039538408/dsh-pixel-model-grouping/releases/tag/v0.3.2) 的 `.tgz` 附件。在运行 DSH 的机器上，进入「设置 → 插件 → 添加插件」，先装主插件，再装分组与钱包，按提示刷新。主插件需要联网下载依赖。ZIP 是插件文件备份，不是 GitHub 自动生成的源码包。
2. 在「设置 → Pixel 配置」保存 Pixel API Key。如要查询房间和账单，另配置同一账号的只读日志令牌（`usage:read`）。不要把凭据提交到仓库或 Issue。
3. 选用 `pixel-codex-subscription` 或 `pixel-api`，点击余额。原生 `pixel-codex` 不显示此钱包。分组插件替换默认选择器，禁用它并刷新可恢复默认选择器。没有准确匹配的账单时不估算费用。

以下自定义索引现在只列出主包。旧扩展请使用上方历史下载地址：

```text
https://raw.githubusercontent.com/X1039538408/dsh-pixel-codex-subscription/main/market.json
```

A UI-only addon for DSH 0.2.2-rc.5. The composer model menu and `/model` share one **Pixel** heading for the existing `pixel-codex`, `pixel-codex-subscription`, and `pixel-api` routes. Duplicate names/IDs show their source. No route, model ID, key, default selection, or transport is changed.

Installation disables the stock browser selector row and composes its patched equivalent under the same client module ID. Disable this bundle in Plugins and refresh to restore the stock selector. Do not disable the separate Pixel adapter. The addon is version-locked; do not grant a compatibility exemption on a newer DSH.

## Wallet · 0.3.2

With adapter 0.8.2, `walletLocal` supplies local usage while the official bill loads. Reopening the same mounted wallet reuses its in-memory bill for 60 seconds. A session stop triggers a debounced background refresh; manual refresh bypasses freshness. Changing session, route, connection or credential epoch drops the snapshot. No polling or persistent bill cache.

Select the balance on a plugin Pixel route to open the wallet. The panel shows the current session's latest usage and recorded subtotal, plus the log token account's Beijing day and month spend. Only the configured Pixel adapter can read logs (`usage:read`); unavailable figures are not estimates. The recharge link opens the official wallet without transferring credentials or making a payment. Requires a browser with native HTML popover support and an adapter providing the `wallet` settings action. The selector build does not generate the wallet client.

## Build and check

From this directory, run `npm run build` (npm and tar required; npm downloads the exact official selector and pinned Prettier), `npm test`, and `npm pack --ignore-scripts --pack-destination ../exports`. Build checks the upstream tarball and exact patch anchors. The upstream selector is MIT-licensed; its notice is reproduced in the distributed selector directory.
