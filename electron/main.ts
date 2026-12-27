import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    Menu,
    nativeTheme,
    powerMonitor,
    type Session,
    safeStorage,
    session,
    shell,
} from "electron";
import { APP_ORIGIN, CREDENTIAL_HEADER, createCredential } from "./access-gate";
import { type AppStateFile, openAppState } from "./app-state";
import {
    buildServiceEnv,
    type DataPaths,
    getDataPaths,
    hasExistingData,
    readConfiguredDataDir,
} from "./data-dir";
import { buildMenuTemplate } from "./menu";
import { describeSecretsError, getMessages } from "./messages";
import { loadOrCreateSecrets, SecretsError } from "./secrets";
import { Services } from "./services";
import { parseThemeSource, THEME_CHANNEL } from "./theme";
import {
    isAllowedPermission,
    isAppUrl,
    isExternalWebUrl,
    isOnboardingUrl,
} from "./window-policy";

let mainWindow: BrowserWindow | null = null;
let services: Services | null = null;
let ready = false;
let quitting = false;
let systemShutdown = false;

function setUpDataDir() {
    const configured = readConfiguredDataDir(process.argv, process.env);
    if (!configured && !app.isPackaged) {
        throw new Error("Development runs need BETTERAINOTE_DATA_DIR.");
    }
    // Before the single-instance lock and safeStorage, which both depend on it.
    if (configured) {
        app.setPath("userData", configured);
    }
    return getDataPaths(app.getPath("userData"));
}

function getServerDir() {
    return app.isPackaged
        ? path.join(process.resourcesPath, "server")
        : path.join(app.getAppPath(), "../server");
}

function windowBackground() {
    return nativeTheme.shouldUseDarkColors ? "#111318" : "#ffffff";
}

/**
 * The system draws the traffic lights and menus. They have to follow the
 * theme chosen in the app, which can differ from the one of the system.
 */
function followAppTheme(state: AppStateFile) {
    nativeTheme.themeSource = state.get().theme;
    nativeTheme.on("updated", () => {
        mainWindow?.setBackgroundColor(windowBackground());
    });
    ipcMain.on(THEME_CHANNEL, (event, value: unknown) => {
        const theme = parseThemeSource(value);
        if (!theme || !isAppUrl(event.senderFrame?.url ?? "")) return;
        if (theme === nativeTheme.themeSource) return;
        nativeTheme.themeSource = theme;
        state.update({ theme });
    });
}

/** Sends the app's own origin to the local server and nowhere else. */
async function connectSession(
    appSession: Session,
    port: number,
    credential: string,
) {
    await appSession.setProxy({
        proxyRules: `http=127.0.0.1:${port}`,
        // Without this, loopback names skip the proxy and go to port 80.
        proxyBypassRules: "<-loopback>",
    });
    await appSession.closeAllConnections();
    appSession.webRequest.onBeforeSendHeaders(
        { urls: [`${APP_ORIGIN}/*`] },
        (details, callback) => {
            callback({
                requestHeaders: {
                    ...details.requestHeaders,
                    [CREDENTIAL_HEADER]: credential,
                },
            });
        },
    );
}

/** The port may be taken by another program now; it must not get requests. */
function disconnectSession(appSession: Session) {
    appSession.webRequest.onBeforeSendHeaders(null);
    void appSession.setProxy({ mode: "direct" });
}

function restrictPermissions(appSession: Session) {
    appSession.setPermissionRequestHandler(
        (_contents, permission, callback, details) =>
            callback(isAllowedPermission(permission, details.requestingUrl)),
    );
    appSession.setPermissionCheckHandler((_contents, permission, origin) =>
        isAllowedPermission(permission, origin),
    );
}

function createWindow(state: AppStateFile) {
    const isMac = process.platform === "darwin";
    const window = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 1024,
        minHeight: 760,
        show: false,
        title: "BetterAINote",
        ...(isMac
            ? {
                  // The page draws the title bar; the traffic lights sit in its row.
                  titleBarStyle: "hiddenInset" as const,
                  trafficLightPosition: { x: 16, y: 12 },
              }
            : {}),
        backgroundColor: windowBackground(),
        webPreferences: {
            preload: path.join(app.getAppPath(), "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webviewTag: false,
            devTools: !app.isPackaged,
        },
    });
    mainWindow = window;
    window.once("ready-to-show", () => window.show());
    window.on("closed", () => {
        mainWindow = null;
    });

    const { webContents } = window;
    webContents.setWindowOpenHandler(({ url }) => {
        if (isExternalWebUrl(url)) {
            void shell.openExternal(url);
        }
        return { action: "deny" };
    });
    const keepInApp = (event: Electron.Event, url: string) => {
        if (isAppUrl(url)) return;
        event.preventDefault();
        if (isExternalWebUrl(url)) {
            void shell.openExternal(url);
        }
    };
    webContents.on("will-navigate", (event) => keepInApp(event, event.url));
    webContents.on("will-redirect", (event) => keepInApp(event, event.url));

    // Full screen hides the traffic lights, so the page can use their space.
    const syncFullScreen = () => {
        void webContents.executeJavaScript(
            `document.documentElement.toggleAttribute("data-fullscreen", ${window.isFullScreen()})`,
        );
    };
    window.on("enter-full-screen", syncFullScreen);
    window.on("leave-full-screen", syncFullScreen);
    webContents.on("dom-ready", syncFullScreen);

    // Onboarding opens until the user has left it once.
    let { onboarded } = state.get();
    let wasOnboarding = false;
    const trackOnboarding = (url: string) => {
        if (onboarded || !isAppUrl(url)) return;
        if (isOnboardingUrl(url)) {
            wasOnboarding = true;
        } else if (wasOnboarding) {
            onboarded = true;
            state.update({ onboarded });
        }
    };
    webContents.on("did-navigate", (_event, url) => trackOnboarding(url));
    webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
        if (isMainFrame) trackOnboarding(url);
    });

    void window.loadURL(
        `${APP_ORIGIN}${onboarded ? "/dashboard" : "/onboarding"}`,
    );
}

function showWindow(state: AppStateFile) {
    if (!ready || quitting) return;
    if (!mainWindow) {
        createWindow(state);
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}

async function start(paths: DataPaths, state: AppStateFile) {
    const messages = getMessages(app.getLocale(), process.platform);
    Menu.setApplicationMenu(
        Menu.buildFromTemplate(buildMenuTemplate(messages, process.platform)),
    );

    const secrets = loadOrCreateSecrets({
        file: paths.secrets,
        cipher: safeStorage,
        hasExistingData: hasExistingData(paths),
    });
    const serverDir = getServerDir();
    if (!existsSync(serverDir)) {
        throw new Error("The server files are missing");
    }

    const appSession = session.defaultSession;
    restrictPermissions(appSession);
    followAppTheme(state);

    services = new Services({
        serverDir,
        logsDir: paths.logs,
        env: buildServiceEnv(paths, secrets),
        onServerExit() {
            ready = false;
            disconnectSession(appSession);
            mainWindow?.destroy();
            const choice = dialog.showMessageBoxSync({
                type: "error",
                message: messages.serverStopped,
                detail: messages.serverStoppedDetail,
                buttons: [messages.restart, messages.quit],
                defaultId: 0,
                cancelId: 1,
            });
            if (choice === 0) {
                app.relaunch();
            }
            app.quit();
        },
        onWorkerGaveUp() {
            void dialog.showMessageBox({
                type: "warning",
                message: messages.workerStopped,
                detail: messages.workerStoppedDetail,
            });
        },
    });

    const credential = createCredential();
    const port = await services.start(credential);
    if (quitting) return;
    await connectSession(appSession, port, credential);
    ready = true;
    services.startWorker();
    showWindow(state);
}

function reportStartFailure(error: unknown, paths: DataPaths) {
    const messages = getMessages(app.getLocale(), process.platform);
    console.error("[main] failed to start:", error);
    try {
        mkdirSync(paths.logs, { recursive: true });
        appendFileSync(
            path.join(paths.logs, "main.log"),
            `${new Date().toISOString()} ${error instanceof Error ? error.stack : String(error)}\n`,
            { mode: 0o600 },
        );
    } catch {
        // The dialog below is still shown.
    }
    dialog.showErrorBox(
        messages.startFailed,
        error instanceof SecretsError
            ? describeSecretsError(messages, error.code, paths.secrets)
            : `${messages.startFailedDetail}\n${paths.logs}`,
    );
}

function run() {
    app.setName("BetterAINote");
    if (!app.isPackaged) {
        // Development data must not depend on the user's real keychain.
        app.commandLine.appendSwitch("use-mock-keychain");
    }

    let paths: DataPaths;
    try {
        paths = setUpDataDir();
    } catch (error) {
        dialog.showErrorBox(
            "BetterAINote",
            error instanceof Error ? error.message : String(error),
        );
        app.exit(1);
        return;
    }

    if (!app.requestSingleInstanceLock()) {
        app.quit();
        return;
    }

    const state = openAppState(paths.state);
    app.on("second-instance", () => showWindow(state));
    app.on("activate", () => showWindow(state));
    // On macOS, sync keeps running without a window; quitting is explicit.
    app.on("window-all-closed", () => {
        if (process.platform !== "darwin") {
            app.quit();
        }
    });
    app.on("before-quit", (event) => {
        // Holding this event back would cancel the user's logout.
        if (!services || systemShutdown) return;
        event.preventDefault();
        if (quitting) return;
        quitting = true;
        // Close first, so that waiting for a sync does not look like a hang.
        mainWindow?.destroy();
        void services.stop().finally(() => app.exit(0));
    });

    void app.whenReady().then(() => {
        powerMonitor.on("shutdown", () => {
            systemShutdown = true;
            quitting = true;
            mainWindow?.destroy();
            // Quit even if another app cancels the shutdown: without its
            // services this one would be an empty shell.
            void services?.stop().finally(() => app.exit(0));
        });
        return start(paths, state).catch((error) => {
            if (quitting) return;
            reportStartFailure(error, paths);
            app.quit();
        });
    });
}

run();
