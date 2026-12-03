# ADR-0012：Observatory 视觉语言（明/暗）

- 状态：已采纳（2026-12-04）
- 相关：[ui-refresh.md](../ui-refresh.md)、[tokens.css](../../web/src/styles/tokens.css)、[observatory.css](../../web/src/styles/observatory.css)

## 背景

现有 UI 是蓝灰控制台；graph.html 的深海军蓝、青色强调、卡片与证据条更符合“经验星座”的产品气质。维护者要求全站采用该视觉，并保留明暗两种主题。

## 决策

1. 以 `tokens.css` 的语义变量为唯一颜色源：深色深海军蓝 + 青/琥珀/红/紫；浅色“日光天文台”纸白 + 深青。
2. 密度不降：审计行 43px、知识库行 53px 保持不变；视觉精致化不牺牲可扫性。
3. 表面用 1px 边、10px 圆角、轻阴影；发光只用于选中/冲突。
4. `ui-refresh.md` 的 IA 与密度原则继续有效；其颜色/表面章节由本 ADR 与 tokens 取代。
5. 不加载外部字体；系统栈 + 等宽。

## 后果

- 全站视觉统一，Map 与既有页面同一语言。
- 明色对比度需持续校验；霓虹青不能直接用于白底文字。
- CSS 迁移期间保留 `data-ui` 对比开关，发布前删除。
