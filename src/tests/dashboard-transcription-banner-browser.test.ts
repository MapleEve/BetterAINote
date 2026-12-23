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

const ROOT = process.cwd();
const ORIGIN = "http://banner.test";
const FIRST = "完成后会自动显示在这里";
const AGAIN = "当前结果仍可阅读";

let browser: Browser;
let script = "";
let page: Page | undefined;

// A real browser and the status poll need longer than the default 5 s.
vi.setConfig({ testTimeout: 40_000 });

beforeAll(async () => {
    const [chromiumBrowser, bundle] = await Promise.all([
        chromium.launch(),
        build({
            absWorkingDir: ROOT,
            alias: {
                "@": path.join(ROOT, "src"),
                "next/navigation": path.join(
                    ROOT,
                    "src/tests/fixtures/next-navigation.ts",
                ),
            },
            bundle: true,
            define: { "process.env.NODE_ENV": '"test"' },
            entryPoints: ["src/tests/fixtures/transcription-banner.tsx"],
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
}, 60_000);
afterEach(async () => {
    await page?.close();
    page = undefined;
});
afterAll(async () => {
    await browser?.close();
});

/**
 * Opens the dashboard on a running transcription. The status answers follow the
 * state the test moves on: the server saves the transcript, makes the title and
 * only then reports success.
 */
async function open(transcribed: boolean) {
    const state = { answers: 0, job: "processing", saved: transcribed };
    const next = await browser.newPage();
    page = next;
    await next.route(`${ORIGIN}/**`, async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/") {
            return route.fulfill({
                body: `<!doctype html><body data-transcribed="${transcribed}"><div id="root"></div></body>`,
                contentType: "text/html",
            });
        }
        if (pathname !== "/api/recordings/A/transcribe") {
            return route.fulfill({ json: {}, status: 404 });
        }
        state.answers += 1;
        return route.fulfill({
            json: {
                job: {
                    remoteStatus: null,
                    requestedAt: "2026-05-01T09:00:00.000Z",
                    status: state.job,
                },
                transcript: state.saved ? { text: "逐字稿已经写入" } : null,
            },
        });
    });
    await next.goto(ORIGIN);
    await next.addScriptTag({ content: script });
    return { page: next, state };
}

const bannerText = (target: Page, text: string) =>
    target.getByText(text, { exact: false });

/** Lets the page take in two more status answers. */
async function nextAnswers(state: { answers: number }) {
    const seen = state.answers;
    await expect
        .poll(() => state.answers, { timeout: 15_000 })
        .toBeGreaterThan(seen + 1);
}

describe("banner of a running transcription", () => {
    it("stays with the first run while its transcript is already there", async () => {
        const { page, state } = await open(false);
        await bannerText(page, FIRST).waitFor();

        state.saved = true;
        await page.getByText("逐字稿已经写入").waitFor({ timeout: 15_000 });
        await nextAnswers(state);

        expect(await bannerText(page, FIRST).count()).toBe(1);
        expect(await bannerText(page, AGAIN).count()).toBe(0);

        state.job = "succeeded";
        await bannerText(page, "逐字稿已生成。").waitFor({ timeout: 15_000 });
        expect(await page.getByText("重新转写完成").count()).toBe(0);
    });

    it("speaks of a re-transcription when there was a transcript before", async () => {
        const { page, state } = await open(true);
        await bannerText(page, AGAIN).waitFor();
        await nextAnswers(state);

        expect(await bannerText(page, AGAIN).count()).toBe(1);

        state.job = "succeeded";
        await page.getByText("重新转写完成").waitFor({ timeout: 15_000 });
    });
});
