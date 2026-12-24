# agh-industry-research

行业与公司研究插件包（Agnes Harness 原生插件）：把一次研究落成可核查的工作区产物。

- **五个工具**：`industry_map`（产业链结构图校验与落盘）、`industry_track`（时间线登记与去重）、`industry_source`（来源登记与 `S<n>` 引用）、`company_scan`（公司速览卡）、`industry_report`（报告组装）。
- **两个方法论技能**：`industry-research-method`、`company-research-method`。
- **产物位置**：`<工作区>/industry-research/<行业>/`（`chain.json`、`chain.md`、`timeline.jsonl`、`sources.json`、`reports/<时间戳>/`）与 `<工作区>/industry-research/companies/<公司>/`（`card.json`、`card.md`），版本记录写入 `industry-research/versions.jsonl`。

## 纪律

- 每个数值必须带来源（`sourceRef` / `source`）与尽量带 `asOf`；缺来源的指标只保留 `key`，作为显式待补槽位。
- 缺口写进 `gaps`，不用估计值填充；报告保留缺口清单与来源回溯表。
- 未被独立核查引擎核验的报告如实标注 `engine: builtin-fallback`，claim 标记 `unverified`。
- 仅供研究，不构成投资建议。

## 能力边界

本宿主没有为插件提供网络抓取通道：`industry_track` 只登记用户显式给出的条目（标题、URL、日期、摘要），页面内容不抓取；`industry_source` 的 URL 只做引用登记，不保存快照；`company_scan` 不检索公开源。需要网页内容时，请先把正文保存为工作区文本文件再登记。

二进制办公文档（`.pdf` / `.doc(x)` / `.xls(x)`）不解析，请先转换为 `.md` / `.txt` / `.csv`。

## 安装

```sh
agh plugins pack ./agh-industry-research <output.tgz>
agh plugins add <output.tgz> --yes
```

许可证：Apache-2.0。
