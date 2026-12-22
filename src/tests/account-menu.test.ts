import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type ItemProps = {
    children?: React.ReactNode;
    "data-control"?: string;
    onSelect?: (event: { preventDefault: () => void }) => unknown;
};

const mocks = vi.hoisted(() => ({
    closeMenu: undefined as unknown,
    items: new Map<string, unknown>(),
    openBrowserPage: vi.fn(),
    signOut: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock("@/lib/auth-client", () => ({ signOut: mocks.signOut }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("@/lib/platform/browser-shell", () => ({
    openBrowserPage: mocks.openBrowserPage,
}));
// The real menu renders its content into a portal only once it is open.
vi.mock("@/components/ui/dropdown-menu", () => {
    const passthrough = ({ children }: { children?: React.ReactNode }) =>
        React.createElement("div", null, children);
    return {
        DropdownMenu: passthrough,
        DropdownMenuContent: (props: {
            children?: React.ReactNode;
            onCloseAutoFocus?: unknown;
        }) => {
            mocks.closeMenu = props.onCloseAutoFocus;
            return React.createElement("div", null, props.children);
        },
        DropdownMenuGroup: passthrough,
        DropdownMenuItem: (props: ItemProps) => {
            mocks.items.set(String(props["data-control"]), props);
            return React.createElement("div", null, props.children);
        },
        DropdownMenuLabel: passthrough,
        DropdownMenuSeparator: () => null,
        DropdownMenuTrigger: passthrough,
    };
});

import {
    AccountMenu,
    type AccountMenuUser,
} from "@/features/dashboard/components/account-menu";

function renderMenu(user?: AccountMenuUser, onOpenSettings = vi.fn()) {
    mocks.items.clear();
    return renderToStaticMarkup(
        React.createElement(AccountMenu, {
            onOpen: vi.fn(),
            onOpenSettings,
            settingsOpen: false,
            triggerRef: { current: null },
            user,
        }),
    );
}

function select(control: string) {
    const item = mocks.items.get(control) as ItemProps | undefined;
    return item?.onSelect?.({ preventDefault: vi.fn() });
}

const signedInUser = { email: "mei@example.com", name: "Mei Lin" };

describe("account menu", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("names the signed-in account and opens settings", () => {
        const onOpenSettings = vi.fn();
        const html = renderMenu(signedInUser, onOpenSettings);

        expect(html).toContain('aria-label="打开账号菜单"');
        expect(html).toContain("Mei Lin");
        expect(html).toContain("mei@example.com");

        // Closing the menu gives the focus back unless settings take it.
        const closeMenu = mocks.closeMenu as (event: unknown) => void;
        const preventDefault = vi.fn();
        closeMenu({ preventDefault });
        expect(preventDefault).not.toHaveBeenCalled();
        select("dashboard-settings");
        expect(onOpenSettings).not.toHaveBeenCalled();
        closeMenu({ preventDefault });
        expect(preventDefault).toHaveBeenCalledOnce();
        expect(onOpenSettings).toHaveBeenCalledOnce();
    });

    it("leaves the app only after the server ended the session", async () => {
        renderMenu(signedInUser);

        mocks.signOut.mockResolvedValueOnce({ error: { status: 500 } });
        select("dashboard-sign-out");
        await vi.waitFor(() => {
            expect(mocks.toastError).toHaveBeenCalledWith(
                "退出登录失败，请重试",
            );
        });
        expect(mocks.openBrowserPage).not.toHaveBeenCalled();

        mocks.signOut.mockResolvedValueOnce({ error: null });
        select("dashboard-sign-out");
        await vi.waitFor(() => {
            expect(mocks.openBrowserPage).toHaveBeenCalledWith("/login");
        });
    });

    it("does not offer sign-out for a local workspace, which has no way back in", () => {
        const html = renderMenu({
            email: "temp-1@local.betterainote.test",
            isAnonymous: true,
            name: "本地工作空间",
        });

        expect(html).toContain("仅本地使用，未登录");
        expect(html).not.toContain("temp-1@local.betterainote.test");
        expect(mocks.items.has("dashboard-settings")).toBe(true);
        expect(mocks.items.has("dashboard-sign-out")).toBe(false);
    });
});
