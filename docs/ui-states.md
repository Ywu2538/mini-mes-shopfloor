# 车间状态色板与安全交互规范

## 1. 状态色板矩阵
- **工单状态**：`PLANNED`（灰）、`DISPATCHED`（蓝）、`IN_PROGRESS`（琥珀黄）、`COMPLETED`（翡翠绿）
- **质检分流**：`PASS`（绿）、`REWORK`（橙黄返工）、`SCRAP`（玫瑰红报废）
- **安灯异常**：`OPEN`（红 · 待确认）→ `ACKED`（黄 · 已响应）→ `IN_PROGRESS`（蓝 · 处理中）→ `CLOSED`（绿 · 已闭环）

## 2. 防重报与幂等锁定
- 扫码报工、派工与异常流转按钮在请求未返回前立即置为 `disabled`，同时自动附带 `Idempotency-Key` 请求头防止车间扫码枪连扫或弱网重试造成重报。

## 3. 安全渲染与双向追溯交互
- **零 innerHTML 安全规范**：全站禁止 `innerHTML` / `eval` / `document.write`，全部使用 `document.createElement` + `textContent` 防范工单备注或条码注入 XSS。
- **追溯点击跳转与 409 反馈**：在用料追溯表点击上游来源工单号直接穿透查看上游工序；触发超报或重复 SN 时顶栏明确提示 `409 OVER_REPORT_BLOCKED` / `409 DUPLICATE_SN`；点击「按问题原料批次召回」秒级标红展示受影响全部成品 SN。
