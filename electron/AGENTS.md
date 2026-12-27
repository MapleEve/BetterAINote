# electron 分层指南

## 目录职责
桌面客户端（macOS arm64 / x64、Windows x64、Linux x64）：主进程、本机服务入口和打包脚本。界面和 API 仍在 `src/`，这里不重复实现。

## 真实文件
- `main.ts`：启动顺序、窗口、单实例、退出。
- `services.ts`：migrate、server、worker 三个子进程的启动、重启和停止。
- `server-entry.ts`、`request-server.ts`、`access-gate.ts`：本机服务和访问控制。
- `preload.ts`、`theme.ts`：页面唯一能调用的接口，让红绿灯和菜单跟随应用主题。
- `app-state.ts`：是否完成引导、上次的主题。
- `secrets.ts`：密钥的生成和读取。
- `data-dir.ts`：数据目录和子进程环境变量。
- `local-user.ts`：固定的本机用户。
- `window-policy.ts`、`menu.ts`、`messages.ts`：导航与权限、菜单、原生提示文案。
- `build.mjs`、`builder-config.mjs`、`assets/`：打包。

## 命令
- `bun run electron:dev`：构建后直接运行，数据在 `tmp/electron-dev`，不使用系统钥匙串。
- `bun run electron:build`：按目标平台在 `out/electron/dist` 生成桌面安装包（macOS `.app`/`.dmg`、Windows NSIS、Linux `AppImage`/`tar.gz`）。
- 支持构建参数：`--reuse-next`（跳过没有改动的 Next 构建）、`--platform=<darwin|win32|linux>`、`--arch=<arm64|x64>`、`--libc=<gnu|musl>`、`--dir`（仅生成未压缩应用目录）。跨平台打包可通过 `BETTERAINOTE_LIBSQL_NATIVE_DIR` 指定目标平台的 `@libsql/*` 原生包目录。

## 禁止事项
- 测试和验收必须用 `--data-dir=` 或 `BETTERAINOTE_DATA_DIR` 指定临时目录，日常测试另加 `--use-mock-keychain`；禁止使用默认数据目录。
- 任何请求（包括静态资源）都必须先通过 `access-gate.ts`，不得增加例外路径。
- 密钥读不出时只能报错，禁止重新生成或覆盖。
- `preload.ts` 只暴露主题同步；新增接口必须校验取值，并用 `isAppUrl` 校验来源。
- 免登录只能由 `server-entry.ts` 在进程内开启，禁止改成环境变量或设置项。
- 禁止在子进程里读取 SQLite BLOB：libsql 会让 Electron 的 utility process 崩溃。

## 升级依赖时
- `server-entry.ts` 使用 Next 的内部接口 `getRequestHandlers`，升级 Next 后要重新打包并实际启动。
- 升级 Electron、libsql 后要在打包后的 `.app` 上重测数据库读写和锁冲突恢复。

## 验证
- `src/tests/electron-*.test.ts`。
- 涉及进程、窗口或打包的改动，要在打包后的 `.app` 上验收。
