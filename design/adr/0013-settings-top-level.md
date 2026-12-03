# ADR-0013：设置作为独立侧边栏入口

- 状态：已采纳（2026-12-04）
- 相关：[ADR-0010](0010-web-information-architecture.md)、[docs/web.md](../../docs/web.md)

## 背景

ADR-0010 把侧边栏限制为 Library / Inbox / Audit 三项，设置放在侧边栏 footer 的图标入口。实际使用中，设置入口过弱且和主题/语言控件挤在一起；维护者要求移除 footer 图标，改为独立菜单。

## 决策

1. 侧边栏新增第四个入口 **Settings**（`/settings`），与三个工作意图并列。
2. 移除 footer 的齿轮图标；主题、语言、版本仍在 footer 常驻。
3. 其余 IA 不变：Map 仍是 Library 的 `List | Map` 模式（ADR-0011），不是第五个入口。

## 后果

- 设置更易发现；侧边栏从三项变为四项，移动端抽屉仍可容纳。
- ADR-0010 的“三项上限”被本 ADR 局部修订；后续新增入口仍需单独 ADR。
