import type { MenuItemConstructorOptions } from "electron";
import type { getMessages } from "./messages";

export function buildMenuTemplate(
    m: ReturnType<typeof getMessages>,
): MenuItemConstructorOptions[] {
    const separator: MenuItemConstructorOptions = { type: "separator" };
    return [
        {
            label: "BetterAINote",
            submenu: [
                { role: "about", label: m.about },
                separator,
                { role: "hide", label: m.hide },
                { role: "hideOthers", label: m.hideOthers },
                { role: "unhide", label: m.showAll },
                separator,
                { role: "quit", label: m.quit },
            ],
        },
        {
            label: m.edit,
            submenu: [
                { role: "undo", label: m.undo },
                { role: "redo", label: m.redo },
                separator,
                { role: "cut", label: m.cut },
                { role: "copy", label: m.copy },
                { role: "paste", label: m.paste },
                { role: "selectAll", label: m.selectAll },
            ],
        },
        {
            label: m.view,
            submenu: [
                { role: "resetZoom", label: m.resetZoom },
                { role: "zoomIn", label: m.zoomIn },
                { role: "zoomOut", label: m.zoomOut },
                separator,
                { role: "togglefullscreen", label: m.fullscreen },
            ],
        },
        {
            label: m.window,
            submenu: [
                { role: "minimize", label: m.minimize },
                { role: "zoom", label: m.zoom },
                { role: "close", label: m.close },
            ],
        },
    ];
}
