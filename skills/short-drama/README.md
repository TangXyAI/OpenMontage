# 短剧技能包

此目录 vendored 自 `D:\AI\shuohao-skills`，源快照提交为 `8af10e0`，日期为 2026-11-29。上游 Apache-2.0 许可证和 NOTICE 保存在本目录。

## 运行要求

- Node.js 18 或更高版本。
- 上游 helper 只使用 Node 标准库，无 npm 依赖。
- 上游只在 macOS + Node 24 测试过；Windows 兼容性尚待单独验证。

## 上游自测入口

每个 skill 均附有不调用模型的 `scripts/selftest.mjs`：

```powershell
node skills/short-drama/upstream/novel-outline/scripts/selftest.mjs
node skills/short-drama/upstream/novel-characters/scripts/selftest.mjs
node skills/short-drama/upstream/novel-art/scripts/selftest.mjs
node skills/short-drama/upstream/novel-script/scripts/selftest.mjs
node skills/short-drama/upstream/novel-staging/scripts/selftest.mjs
node skills/short-drama/upstream/novel-storyboard/scripts/selftest.mjs
node skills/short-drama/upstream/character-refs/scripts/selftest.mjs
```

这些自测入口已记录，本次集成未运行它们。
