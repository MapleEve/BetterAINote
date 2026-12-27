import type { SecretsErrorCode } from "./secrets";

const en = {
    about: "About BetterAINote",
    close: "Close Window",
    copy: "Copy",
    cut: "Cut",
    edit: "Edit",
    file: "File",
    fullscreen: "Toggle Full Screen",
    hide: "Hide BetterAINote",
    hideOthers: "Hide Others",
    minimize: "Minimize",
    paste: "Paste",
    quit: "Quit BetterAINote",
    redo: "Redo",
    resetZoom: "Actual Size",
    selectAll: "Select All",
    showAll: "Show All",
    undo: "Undo",
    view: "View",
    window: "Window",
    zoom: "Zoom",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    startFailed: "BetterAINote could not start",
    startFailedDetail: "Your data has not been changed. Details are in:",
    restart: "Restart",
    serverStopped: "BetterAINote stopped unexpectedly",
    serverStoppedDetail: "Your saved data is kept. Restart to continue.",
    workerStopped: "Background sync has stopped",
    workerStoppedDetail:
        "Syncing and transcription will not run until you quit and reopen BetterAINote.",
    secretsUnavailable:
        "The macOS keychain is not available, so the saved keys cannot be read. Unlock the login keychain and open BetterAINote again. Nothing was changed.",
    secretsMissing:
        "The key file for this data is missing. New keys were not created, because they could not decrypt your saved source credentials. Restore this file and open BetterAINote again:",
    secretsUnreadable:
        "The saved keys could not be decrypted. If macOS asked for keychain access, open BetterAINote again and allow it. Nothing was changed. Key file:",
};

type Messages = typeof en;

const zh: Messages = {
    about: "关于 BetterAINote",
    close: "关闭窗口",
    copy: "复制",
    cut: "剪切",
    edit: "编辑",
    file: "文件",
    fullscreen: "切换全屏",
    hide: "隐藏 BetterAINote",
    hideOthers: "隐藏其他",
    minimize: "最小化",
    paste: "粘贴",
    quit: "退出 BetterAINote",
    redo: "重做",
    resetZoom: "实际大小",
    selectAll: "全选",
    showAll: "全部显示",
    undo: "撤销",
    view: "显示",
    window: "窗口",
    zoom: "缩放",
    zoomIn: "放大",
    zoomOut: "缩小",
    startFailed: "BetterAINote 无法启动",
    startFailedDetail: "你的数据没有改动。详细信息在：",
    restart: "重新启动",
    serverStopped: "BetterAINote 意外停止",
    serverStoppedDetail: "已保存的数据不受影响，重新启动后可以继续使用。",
    workerStopped: "后台同步已停止",
    workerStoppedDetail:
        "退出并重新打开 BetterAINote 之前，同步和转写不会继续。",
    secretsUnavailable:
        "无法使用 macOS 钥匙串，因此读不出已保存的密钥。请解锁登录钥匙串后重新打开 BetterAINote。没有改动任何数据。",
    secretsMissing:
        "这份数据的密钥文件不见了。为避免已保存的来源凭据无法解密，没有生成新密钥。请恢复下面的文件后重新打开 BetterAINote：",
    secretsUnreadable:
        "已保存的密钥无法解密。如果 macOS 询问过钥匙串权限，请重新打开 BetterAINote 并选择允许。没有改动任何数据。密钥文件：",
};

const platformSecretsOverrides: Record<
    "win32" | "linux",
    {
        en: Pick<Messages, "secretsUnavailable" | "secretsUnreadable">;
        zh: Pick<Messages, "secretsUnavailable" | "secretsUnreadable">;
    }
> = {
    win32: {
        en: {
            secretsUnavailable:
                "Windows credential storage is not available, so the saved keys cannot be read. Sign in to the same Windows user account and open BetterAINote again. Nothing was changed.",
            secretsUnreadable:
                "The saved keys could not be decrypted with Windows credential storage. Sign in to the same Windows user account and open BetterAINote again. Nothing was changed. Key file:",
        },
        zh: {
            secretsUnavailable:
                "无法使用 Windows 凭据存储，因此读不出已保存的密钥。请登录同一 Windows 用户账户后重新打开 BetterAINote。没有改动任何数据。",
            secretsUnreadable:
                "无法通过 Windows 凭据存储解密已保存的密钥。请确认已登录同一 Windows 用户账户后重新打开 BetterAINote。没有改动任何数据。密钥文件：",
        },
    },
    linux: {
        en: {
            secretsUnavailable:
                "The system keyring is not available, so the saved keys cannot be read. Unlock your system keyring and open BetterAINote again. Nothing was changed.",
            secretsUnreadable:
                "The saved keys could not be decrypted. If your system keyring asked for access, unlock it and open BetterAINote again. Nothing was changed. Key file:",
        },
        zh: {
            secretsUnavailable:
                "无法使用系统密钥环，因此读不出已保存的密钥。请解锁系统密钥环后重新打开 BetterAINote。没有改动任何数据。",
            secretsUnreadable:
                "已保存的密钥无法解密。如果系统密钥环询问过访问权限，请解锁并重新打开 BetterAINote。没有改动任何数据。密钥文件：",
        },
    },
};

export function getMessages(
    locale: string,
    platform: NodeJS.Platform = process.platform,
): Messages {
    const isZh = locale.toLowerCase().startsWith("zh");
    const base = isZh ? zh : en;
    if (platform === "darwin") {
        return base;
    }
    const key = platform === "win32" ? "win32" : "linux";
    const overrides = isZh
        ? platformSecretsOverrides[key].zh
        : platformSecretsOverrides[key].en;
    return {
        ...base,
        ...overrides,
    };
}

export function describeSecretsError(
    messages: Messages,
    code: SecretsErrorCode,
    file: string,
) {
    switch (code) {
        case "unavailable":
            return messages.secretsUnavailable;
        case "missing":
            return `${messages.secretsMissing}\n${file}`;
        case "unreadable":
            return `${messages.secretsUnreadable}\n${file}`;
    }
}
