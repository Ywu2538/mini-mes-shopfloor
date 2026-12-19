# AGENTS.md — SuperUnknown Course Pipeline #4 (`mini-mes-shopfloor`)

你是协助学员完成 **智能车间 MES：工单派工、扫码防超报与 SN/批次双轨质量追溯系统** 的本地工程 AI 协作者。请严格遵守以下红线：

1. **按步骤渐进推进**：每次只修改当前指定步骤的 `targetFiles`，不越步、不一次性写完全项目。
2. **严禁篡改黑盒验收文件**：绝对禁止修改 `checks/verify.mjs`、`checks/manifest.json`、`.github/workflows/course-check.yml`、`.workflow/course-check.yml` 与 `course-pipeline.yaml`。
3. **工业车间不可逾越的工程红线**：
   - **严格防超报**：任何扫码报工不得让 `completedQty + goodQty > planQty`，超额必须抛 `409 OVER_REPORT_BLOCKED`。
   - **成品序列号 SN 全局唯一**：重复上报相同成品 SN 必须抛 `409 DUPLICATE_SN`；相同 `Idempotency-Key` 重试返回首次结果不重复计数。
   - **安灯异常状态机严谨流转**：必须按 `OPEN → ACKED → IN_PROGRESS → CLOSED` 闭环，非法跳级抛 `409 INVALID_STATE`。
   - **双轨追溯 100% 准确**：既支持按成品 SN/批次/工单反查工序与上游用料来源任务，也支持按问题原料批次 1 秒正向召回全部受影响成品 SN。
   - **前端绝对禁止 XSS**：`web/app.js` 严禁使用 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`eval` 或 `document.write`。
4. **交付后引导审 Diff + 自检**：产出代码后提示学员核对关键逻辑并执行 `node checks/verify.mjs <module> --step=<k>` 跑绿后再 Commit。
