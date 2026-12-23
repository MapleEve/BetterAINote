import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// There is no DOM test environment. State and effects are kept here so the
// banner can listen to the real window events and react to them.
const harness = vi.hoisted(() => {
    let cursor = 0;
    let slots: unknown[] = [];
    let cleanups: (() => void)[] = [];
    let mounted = false;
    return {
        begin() {
            cursor = 0;
        },
        reset() {
            for (const cleanup of cleanups) cleanup();
            cleanups = [];
            slots = [];
            mounted = false;
        },
        useEffect(effect: () => (() => void) | undefined) {
            if (mounted) return;
            mounted = true;
            const cleanup = effect();
            if (cleanup) cleanups.push(cleanup);
        },
        useState(initial: unknown) {
            const index = cursor++;
            if (!(index in slots)) {
                slots[index] =
                    typeof initial === "function" ? initial() : initial;
            }
            return [
                slots[index],
                (next: unknown) => {
                    slots[index] =
                        typeof next === "function" ? next(slots[index]) : next;
                },
            ];
        },
    };
});

vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    useEffect: harness.useEffect,
    useState: harness.useState,
}));
vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({ language: "en-US" }),
}));

import { SystemBanner } from "@/features/dashboard/components/system-banner";

type Props = Record<string, unknown>;

let browserWindow: EventTarget;

function setOnline(onLine: boolean) {
    vi.stubGlobal("navigator", { onLine });
}

/** Expands the banner's own components; buttons stay elements. */
function elements(): ReactElement<Props>[] {
    harness.begin();
    const found: ReactElement<Props>[] = [];
    const visit = (node: unknown) => {
        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }
        if (!node || typeof node !== "object") return;
        const element = node as ReactElement<Props>;
        if (!element.props) return;
        const type = element.type as unknown;
        if (
            typeof type === "function" &&
            /^(?:SystemBanner|Banner$)/.test((type as { name: string }).name)
        ) {
            visit((type as (props: Props) => unknown)(element.props));
            return;
        }
        found.push(element);
        visit(element.props.children);
    };
    visit(SystemBanner({}));
    return found;
}

const text = () =>
    elements()
        .map((element) => element.props.children)
        .filter((child) => typeof child === "string")
        .join("\n");
const button = (name: string) =>
    elements().find(
        (element) =>
            typeof element.props.onClick === "function" &&
            (element.props["aria-label"] === name ||
                element.props.children === name),
    );
const region = (role: string) =>
    elements().filter((element) => element.props.role === role);
const click = (name: string) => {
    const target = button(name);
    if (!target) throw new Error(`No button "${name}"`);
    (target.props.onClick as () => void)();
};
const announce = (detail: Props) =>
    browserWindow.dispatchEvent(
        new CustomEvent("betterainote:system-banner", { detail }),
    );

beforeEach(() => {
    browserWindow = new EventTarget();
    vi.stubGlobal("window", browserWindow);
    setOnline(true);
});

afterEach(() => {
    harness.reset();
    vi.unstubAllGlobals();
});

describe("system banner", () => {
    it("stays quiet while nothing is wrong", () => {
        expect(elements()).toEqual([]);
    });

    it("announces being offline without offering a retry that cannot work", () => {
        setOnline(false);

        const [banner] = region("status");
        expect(banner.props["aria-live"]).toBe("polite");
        expect(text()).toContain("Offline");
        expect(text()).toContain(
            "Downloaded recordings and transcripts remain readable.",
        );
        expect(button("Retry sync")).toBeUndefined();
        expect(button("Dismiss")).toBeDefined();
    });

    it("stays dismissed until the connection drops again", () => {
        setOnline(false);
        elements();
        click("Dismiss");
        expect(elements()).toEqual([]);

        browserWindow.dispatchEvent(new Event("offline"));
        expect(region("status")).toHaveLength(1);
        browserWindow.dispatchEvent(new Event("online"));
        expect(elements()).toEqual([]);
    });

    it.each([
        ["permission-denied", "Recording folder permission denied"],
        ["db-locked", "Local database is in use"],
        ["runtime-unavailable", "Sync runtime is temporarily unavailable"],
    ])("asks the page to sync again for %s", (state, title) => {
        const onAction = vi.fn();
        browserWindow.addEventListener(
            "betterainote:system-banner-action",
            (event) => onAction((event as CustomEvent).detail),
        );
        elements();
        announce({ id: "source-sync-system", state });

        expect(region("alert")).toHaveLength(1);
        expect(text()).toContain(title);
        click("Retry sync");
        expect(onAction).toHaveBeenCalledOnce();
        expect(onAction).toHaveBeenCalledWith({
            action: "retry-sync",
            id: "source-sync-system",
            state,
        });

        click("Dismiss");
        expect(elements()).toEqual([]);
        expect(onAction).toHaveBeenCalledOnce();
    });

    it("clears a problem once it is reported as over", () => {
        elements();
        announce({ id: "source-sync-system", state: "db-locked" });
        expect(region("alert")).toHaveLength(1);
        announce({ id: "source-sync-system", state: null });
        expect(elements()).toEqual([]);
    });
});
