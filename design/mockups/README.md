# UI refresh mockups

`design/ui-refresh.md` 的三张高保真静态稿：

| 文件 | 页面 |
|---|---|
| `library.html` / `library.png` | 知识库（全宽列表 + 详情抽屉） |
| `audit.html` / `audit.png` | 审计（筛选 + 统计 + 表格） |
| `inbox.html` / `inbox.png` | 收件箱（冲突/待审/缺口） |

这些是**静态设计稿**，不连后端、不是生产代码；数据为虚构示例。

## 查看

直接用浏览器打开对应 `.html`。PNG 为 1440×900 @2x，供评审/贴图使用。

## 重新生成 PNG（macOS）

在仓库根目录执行（通过仓库的 `qa-shot.sh` 启动，自动带 `--use-mock-keychain`，不要覆盖 HOME）：

```bash
for p in library audit inbox; do
  ./scripts/qa-shot.sh \
    "file://$PWD/design/mockups/$p.html" \
    "$PWD/design/mockups/$p.png" 1440 900 2
done
```

## 约定

- 设计文档默认用 ASCII 图；本目录是**视觉评审例外**，评审通过后再决定是否转为代码/截图基线。
- 改动稿子时同步更新 `design/ui-refresh.md` 里的 token 与尺寸，避免稿子和规范漂移。
