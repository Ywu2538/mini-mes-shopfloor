# 多技术栈扩展约定 (`stacks/`)

默认零依赖 Node 22+ 实现位于 `server/` 与 `web/`，同时预留以下企业级多语言技术栈同契约扩展位：
- `stacks/be-java/`：Java 21 + Spring Boot 3.5 + MyBatis-Plus + PostgreSQL（对标国内主流 RuoYi-Vue-Plus / MES 后端架构）
- `stacks/be-go/`：Go 1.23 + Gin + pgx
- `stacks/be-py/`：Python 3.12 + FastAPI + SQLAlchemy 2
- `stacks/fe-vue/`：Vue 3.5 + TypeScript + Element Plus（对标现代工业 MES 前端）
