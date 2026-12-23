import { contextBridge, ipcRenderer } from "electron";
import { THEME_CHANNEL } from "./theme";

// The page gets this one function and no other access to Electron.
contextBridge.exposeInMainWorld("betterainoteDesktop", {
    setTheme(theme: unknown) {
        ipcRenderer.send(THEME_CHANNEL, theme);
    },
});
