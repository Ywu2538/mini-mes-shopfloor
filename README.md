# MiniMES Shopfloor — 离散制造智能车间 MES 与双轨质量追溯系统

> SuperUnknown 项目实战第 4 门课独立模板仓 · 对标 **Carbon (2.9k+★)** · **InvenTree (8.1k+★)** · 现代离散制造车间 MES

## 核心工业工程能力
1. **工单派工与并发防超报**：`PLANNED → DISPATCHED → IN_PROGRESS → COMPLETED`，20 并发抢报严格拦截超计划量（`409 OVER_REPORT_BLOCKED`）与重复成品 SN（`409 DUPLICATE_SN`），并支持 `Idempotency-Key` 弱网防重。
2. **质检不良分流与安灯异常闭环**：支持质检合格/返工/报废判定，异常安灯严格遵循 `OPEN → ACKED → IN_PROGRESS → CLOSED` 状态闭环。
3. **SN + 批次双轨双向质量追溯**：支持按成品序列号 SN / 批次号 / 工单号三入口查工序时间轴与上游来源工单，并支持 1 秒正向召回某问题原料批次关联的全部成品 SN。
4. **双视觉形态（工厂真实架构）**：浅色精益车间工作台（班次条 + 小时产出柱图 + 在制进度 + 双轨追溯页）+ 暗色分楼层电子生产大屏。

## 快速开始
```bash
node checks/verify.mjs --check-integrity
node checks/verify.mjs mes-prd --step=1
npm start
```
