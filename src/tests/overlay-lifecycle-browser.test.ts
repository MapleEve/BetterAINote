import path from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { build } from "esbuild";
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from "vitest";

/**
 * Overlays stay mounted while they fade out, so what happens around closing can
 * only be seen in a browser. The real components run on a page whose requests
 * are answered here.
 */
const ROOT = path.resolve(import.meta.dirname, "../..");
const ORIGIN = "http://overlay.test";

let browser: Browser;
let script = "";
let styles = "";
let page: Page | undefined;

type Reply = { body?: unknown; delay?: number; status?: number };
type Seen = { body: unknown; method: string; path: string };

async function open(
    scene: "runs" | "sources" | "tags" | "title",
    reply: (request: Seen, index: number) => Reply = () => ({}),
) {
    const seen: Seen[] = [];
    const next = await browser.newPage();
    page = next;
    await next.route(`${ORIGIN}/**`, async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname === "/") {
            return route.fulfill({
                body: `<!doctype html><style>
                    :root { --accent: rgb(0 100 200) }
                    @keyframes test-fade { to { opacity: 0 } }
                    [data-slot="popover-content"] { background: white; width: 320px }
                    [data-slot="popover-content"][data-state="closed"] { animation: test-fade 300ms forwards !important }
                </style><body data-scene="${scene}"><div id="root"></div></body>`,
                contentType: "text/html",
            });
        }
        const entry = {
            body: request.postDataJSON() as unknown,
            method: request.method(),
            path: pathname,
        };
        seen.push(entry);
        const {
            body = {},
            delay = 0,
            status = 200,
        } = reply(entry, seen.length - 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
        await route.fulfill({ json: body, status }).catch(() => {});
    });
    await next.goto(`${ORIGIN}/`);
    await next.addStyleTag({ content: styles });
    await next.addScriptTag({ content: script });
    return { page: next, seen };
}

const bridge = (target: Page, name: string, ...args: unknown[]) =>
    target.evaluate(
        ([key, values]) =>
            (
                window as unknown as {
                    bridge: Record<string, (...input: unknown[]) => unknown>;
                }
            ).bridge[key as string](...(values as unknown[])),
        [name, args] as const,
    );
const popover = (target: Page) =>
    target.locator('[data-slot="popover-content"]');
/**
 * Waits until the popover is shown and hears presses outside it: Radix starts
 * listening in a zero timeout after mounting, and a script can press sooner.
 */
const popoverReady = async (target: Page) => {
    await popover(target).waitFor();
    await target.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
};

// A real browser on a busy machine needs longer than the default 5 s.
vi.setConfig({ testTimeout: 20_000 });

beforeAll(async () => {
    const [chromiumBrowser, bundle] = await Promise.all([
        chromium.launch(),
        build({
            absWorkingDir: ROOT,
            alias: { "@": path.join(ROOT, "src") },
            bundle: true,
            define: { "process.env.NODE_ENV": '"test"' },
            entryPoints: ["src/tests/fixtures/overlay-lifecycle.tsx"],
            format: "iife",
            jsx: "automatic",
            outdir: "out",
            write: false,
        }),
    ]);
    browser = chromiumBrowser;
    script =
        bundle.outputFiles.find((file) => file.path.endsWith(".js"))?.text ??
        "";
    styles =
        bundle.outputFiles.find((file) => file.path.endsWith(".css"))?.text ??
        "";
}, 60_000);
afterEach(async () => {
    await page?.close();
    page = undefined;
});
afterAll(async () => {
    await browser?.close();
});

const tag = (id: string, name = id) => ({
    color: "blue",
    icon: "tag",
    id,
    name,
});

describe("tag manager while another recording is opened", () => {
    /** Answers like the server, with the slow request the test is about. */
    const tagServer =
        (delay: number) =>
        ({ body, method, path: url }: Seen): Reply => {
            if (method === "PUT") {
                const { tagIds } = body as { tagIds: string[] };
                return { body: { tags: tagIds.map((id) => tag(id)) }, delay };
            }
            if (method === "POST") return { body: { tag: tag("new") }, delay };
            if (method === "PATCH") {
                return { body: { tag: tag("a1", "renamed") }, delay };
            }
            return { body: { deleted: url }, delay };
        };

    // Clicking a row, or the player moving on to the next recording: both end in
    // the same change of the selected recording.
    it.each([
        ["after a while", 150],
        ["at once", 0],
    ])("adds a new tag to the recording it was made for, switched %s", async (_when, wait) => {
        const { page, seen } = await open("tags", tagServer(400));
        await page.click('[data-control="recording-tag-manager"]');
        await page.fill('[data-control="recording-tag-create-name"]', "new");
        await page.click('[data-control="recording-tag-create"]');
        await page.waitForTimeout(wait);
        // Read in the same step: the popover is only there while it fades.
        const fading = await page.evaluate(() => {
            const { bridge } = window as unknown as {
                bridge: { select: (id: string) => void };
            };
            bridge.select("B");
            const content = document.querySelector(
                '[data-slot="popover-content"]',
            );
            return {
                state: content?.getAttribute("data-state"),
                tags: [
                    ...(content?.querySelectorAll(
                        '[data-part="recording-tag-selected-chip"]',
                    ) ?? []),
                ].map((chip) => chip.textContent),
            };
        });
        // The fading popover still belongs to A.
        expect(fading).toEqual({ state: "closed", tags: ["a1", "a2"] });

        await expect
            .poll(() => seen.filter(({ method }) => method === "PUT"))
            .toEqual([
                {
                    body: { tagIds: ["a1", "a2", "new"] },
                    method: "PUT",
                    path: "/api/recordings/A/tags",
                },
            ]);
        await expect
            .poll(() => bridge(page, "tagsOf", "A"))
            .toEqual(["a1", "a2", "new"]);
        expect(await bridge(page, "tagsOf", "B")).toEqual(["b1"]);
    });

    it("does not lock or steal the focus of the next recording", async () => {
        const { page, seen } = await open("tags", tagServer(500));
        await page.click('[data-control="recording-tag-manager"]');
        await page.fill('[data-control="recording-tag-create-name"]', "new");
        await page.click('[data-control="recording-tag-create"]');
        await bridge(page, "select", "B");
        await expect.poll(() => popover(page).count()).toBe(0);
        // A's tag exists now, and putting it on A is under way.
        await expect
            .poll(() => seen.some(({ method }) => method === "PUT"))
            .toBe(true);
        for (const leave of [
            () => page.keyboard.press("Escape"),
            () => page.click('[data-testid="elsewhere"]', { force: true }),
        ]) {
            await page.click('[data-control="recording-tag-manager"]');
            await popoverReady(page);
            await leave();
            await expect.poll(() => popover(page).count()).toBe(0);
        }
        await expect
            .poll(() => bridge(page, "tagsOf", "A"))
            .toEqual(["a1", "a2", "new"]);
        expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(
            "INPUT",
        );
    });

    it("keeps both changes when the user comes back before the first is saved", async () => {
        const { page, seen } = await open("tags", tagServer(400));
        await page.click('[data-control="recording-tag-manager"]');
        await page.fill('[data-control="recording-tag-create-name"]', "new");
        await page.click('[data-control="recording-tag-create"]');
        await bridge(page, "select", "B");
        await bridge(page, "select", "A");
        await expect.poll(() => popover(page).count()).toBe(0);
        await page.click('[data-control="recording-tag-manager"]');
        await page.click('[data-tag-id="b1"]');

        await expect
            .poll(
                () =>
                    seen
                        .filter(({ method }) => method === "PUT")
                        .map(({ body }) => body),
                { timeout: 5_000 },
            )
            .toEqual([
                { tagIds: ["a1", "a2", "new"] },
                { tagIds: ["a1", "a2", "new", "b1"] },
            ]);
        await expect
            .poll(() => bridge(page, "tagsOf", "A"))
            .toEqual(["a1", "a2", "new", "b1"]);
    });

    it("goes on with the next change when the first one fails", async () => {
        let failed = false;
        const { page } = await open("tags", (request) => {
            if (request.method === "POST" && !failed) {
                failed = true;
                return { delay: 300, status: 500 };
            }
            return tagServer(0)(request);
        });
        await page.click('[data-control="recording-tag-manager"]');
        await page.fill('[data-control="recording-tag-create-name"]', "new");
        await page.click('[data-control="recording-tag-create"]');
        await bridge(page, "select", "B");
        await bridge(page, "select", "A");
        await expect.poll(() => popover(page).count()).toBe(0);
        await page.click('[data-control="recording-tag-manager"]');
        await page.click('[data-tag-id="a2"]');
        await expect.poll(() => bridge(page, "tagsOf", "A")).toEqual(["a1"]);
    });

    it.each([
        ["renaming", "recording-tag-save", ["renamed", "a2"]],
        ["deleting", "recording-tag-delete", ["a2"]],
    ])("finishes %s a tag on the recording it started from", async (_what, control, expected) => {
        const { page } = await open("tags", tagServer(300));
        await page.click('[data-control="recording-tag-manager"]');
        await page.click('[data-control="recording-tag-catalog-edit"]');
        await page.click('[data-tag-id="a1"]');
        if (control === "recording-tag-delete") {
            await page.getByRole("button", { name: "Delete tag" }).click();
        } else {
            await page.fill(
                '[data-control="recording-tag-edit-name"]',
                "renamed",
            );
        }
        await page.click(`[data-control="${control}"]`);
        await bridge(page, "select", "B");
        await expect.poll(() => bridge(page, "tagsOf", "A")).toEqual(expected);
        expect(await bridge(page, "tagsOf", "B")).toEqual(["b1"]);
    });
});

describe("keyboard focus", () => {
    it.each([
        ["tags", "recording-tag-manager"],
        ["title", "ai-rename"],
    ] as const)("stays inside the open %s popover when tabbing through it", async (scene, control) => {
        const { page } = await open(scene);
        await page.click(`[data-control="${control}"]`);
        await popoverReady(page);
        for (const key of ["Tab", "Shift+Tab"]) {
            for (let press = 0; press < 25; press += 1) {
                await page.keyboard.press(key);
                expect(
                    await popover(page).evaluate((element) =>
                        element.contains(document.activeElement),
                    ),
                    `${key} ${press}`,
                ).toBe(true);
            }
        }
        expect(await popover(page).getAttribute("data-state")).toBe("open");
    });
});

describe("title preview", () => {
    const focused = (target: Page) =>
        target.evaluate(
            () =>
                document.activeElement?.getAttribute("data-testid") ??
                document.activeElement?.getAttribute("data-control"),
        );

    it("leaves the focus where the user pressed, and returns it on Escape", async () => {
        const { page } = await open("title");
        await page.click('[data-control="ai-rename"]');
        await popoverReady(page);
        await page.click('[data-testid="elsewhere"]');
        await page.keyboard.type("abc");
        await page.waitForTimeout(400);
        expect(await popover(page).count()).toBe(0);
        expect(await focused(page)).toBe("elsewhere");
        expect(await page.inputValue('[data-testid="elsewhere"]')).toBe("abc");

        await page.click('[data-control="ai-rename"]');
        await popoverReady(page);
        await page.keyboard.press("Escape");
        await expect.poll(() => popover(page).count()).toBe(0);
        expect(await focused(page)).toBe("ai-rename");
    });

    it("returns the focus once the title is saved from the keyboard", async () => {
        const { page } = await open("title");
        await page.click('[data-control="ai-rename"]');
        await page.getByRole("button", { name: "Apply" }).focus();
        await bridge(page, "applying", true);
        await page.waitForTimeout(50);
        await bridge(page, "saved");
        await expect.poll(() => popover(page).count()).toBe(0);
        expect(await focused(page)).toBe("ai-rename");
    });

    it("shows that a title is being made", async () => {
        const { page } = await open("title");
        await bridge(page, "loading");
        await page.click('[data-control="ai-rename"]');
        const spinner = popover(page).locator('[data-slot="spinner"]');
        const { centered, ring } = await spinner.evaluate((element) => {
            const own = element.getBoundingClientRect();
            const parent = element.parentElement?.getBoundingClientRect();
            return {
                centered:
                    Math.abs(
                        own.x +
                            own.width / 2 -
                            ((parent?.x ?? 0) + (parent?.width ?? 0) / 2),
                    ) < 1,
                ring: new Set(
                    ["Top", "Right", "Bottom", "Left"].map(
                        (side) =>
                            getComputedStyle(element)[
                                `border${side}Color` as "borderTopColor"
                            ],
                    ),
                ).size,
            };
        });
        expect(centered).toBe(true);
        // The moving part stands out from a faint full ring.
        expect(ring).toBe(2);
    });

    it("stays while the title is being saved", async () => {
        const { page } = await open("title");
        await page.click('[data-control="ai-rename"]');
        await popoverReady(page);
        await bridge(page, "applying", true);
        await page.keyboard.press("Escape");
        await page.click('[data-testid="elsewhere"]');
        await page.waitForTimeout(100);
        expect(await popover(page).getAttribute("data-state")).toBe("open");
    });
});

describe("sources after a sync", () => {
    const sources = (...providers: string[]) => ({
        sources: providers.map((provider) => ({ provider })),
    });
    const shown = (target: Page, id = "sources") =>
        target.textContent(`[data-testid="${id}"]`);

    it("reads the sources again when the very first sync ends", async () => {
        const { page, seen } = await open("sources", (_request, index) => ({
            body: sources(index === 0 ? "before" : "after"),
        }));
        await expect.poll(() => shown(page)).toBe("before");
        await bridge(page, "finishSync", null);
        await page.waitForTimeout(50);
        expect(seen).toHaveLength(1);
        await bridge(page, "finishSync", 1);
        await expect.poll(() => shown(page)).toBe("after");
    });

    it("does not read them twice for a sync that ended earlier", async () => {
        const { page, seen } = await open("sources", () => ({
            body: sources("a"),
        }));
        await expect.poll(() => shown(page)).toBe("a");
        await bridge(page, "finishSync", 1);
        await page.waitForTimeout(100);
        expect(seen).toHaveLength(1);
    });

    it("clears an earlier load error once the sources arrive", async () => {
        const { page } = await open("sources", (_request, index) =>
            index === 0 ? { status: 500 } : { body: sources("a") },
        );
        await expect.poll(() => shown(page, "failed")).toBe("true");
        await bridge(page, "finishSync", 1);
        await bridge(page, "finishSync", 2);
        await expect.poll(() => shown(page)).toBe("a");
        expect(await shown(page, "failed")).toBe("false");
    });

    it("ignores a slow old answer and keeps the list when a read fails", async () => {
        const { page } = await open("sources", (_request, index) =>
            index === 0
                ? { body: sources("old"), delay: 400 }
                : index === 1
                  ? { body: sources("new") }
                  : { status: 500 },
        );
        await page.getByRole("button", { name: "reload" }).click();
        await expect.poll(() => shown(page)).toBe("new");
        await page.waitForTimeout(500);
        expect(await shown(page)).toBe("new");
        await page.getByRole("button", { name: "reload" }).click();
        await expect.poll(() => shown(page, "failed")).toBe("true");
        expect(await shown(page)).toBe("new");
    });
});

describe("transcription runs", () => {
    it("notes a new run while a less urgent update waits, without updating forever", async () => {
        const { page } = await open("runs");
        const run = page.getByTestId("run");
        await bridge(page, "startRun");
        await expect.poll(() => run.textContent()).toBe("processing false");
        await bridge(page, "finishRun");
        // The transcript came with this run, so nothing was replaced.
        await expect.poll(() => run.textContent()).toBe("succeeded false");
        // Both waiting updates are through by now.
        await page.waitForTimeout(400);
        expect(await bridge(page, "renders")).toBeLessThan(20);
    });
});
