/**
 * The whole dashboard without a DOM: a stub browser, scripted server answers
 * and the element tree to read and press. The test file mocks "react" with the
 * hook store.
 */
import { isValidElement, type ReactElement } from "react";
import { vi } from "vitest";
import type { Recording } from "@/types/recording";
import { hooks, settle } from "./hook-store";

/** Components that only arrange others; they are opened up to reach inside. */
const ARRANGING = new Set([
    "DashboardSidebar",
    "DashboardTitlebar",
    "DashboardTopbar",
    "RecordingDetailHeader",
    "RecordingDetailPane",
    "RecordingListPane",
    "SourceReportPane",
    "SourceCopyActions",
]);

type Element = ReactElement<Record<string, unknown>>;

/** Every element of the tree, also those handed over as props. */
export function elements(node: unknown): Element[] {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!isValidElement<Record<string, unknown>>(node)) return [];
    const type = node.type as unknown;
    if (typeof type === "function" && ARRANGING.has(type.name)) {
        return [node, ...elements(type(node.props))];
    }
    return [node, ...Object.values(node.props).flatMap(elements)];
}

export function recording(
    id: string,
    changes: Partial<Recording> = {},
): Recording {
    return {
        id,
        filename: `Title ${id}`,
        duration: 1000,
        startTime: "2026-05-01T10:00:00.000Z",
        filesize: 1,
        providerDeviceId: "device",
        upstreamDeleted: false,
        sourceProvider: "ticnote",
        sourceRecordingId: `source-${id}`,
        hasAudio: true,
        audioUrl: `/api/recordings/${id}/audio`,
        tags: [],
        ...changes,
    } as Recording;
}

export type Request = { method: string; url: string; body?: unknown };
type Answer = Response | Promise<Response> | undefined;

export function installDashboard(path = "/dashboard") {
    const storage = new Map<string, string>();
    const location = new URL(path, "http://app.test");
    const timers = new Map<number, () => void>();
    const frames: Array<() => void> = [];
    const history: string[] = [];
    const requests: Request[] = [];
    const handlers: Array<(request: Request) => Answer> = [];
    let nextTimer = 1;

    const navigate = (_state: unknown, _title: string, url: string) => {
        history.push(url);
        location.href = new URL(url, location).href;
    };
    const target = {
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    };
    const setTimer = (run: () => void) => {
        timers.set(nextTimer, run);
        return nextTimer++;
    };
    vi.stubGlobal("window", {
        ...target,
        location,
        history: { state: null, pushState: navigate, replaceState: navigate },
        localStorage: {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
            removeItem: (key: string) => storage.delete(key),
        },
        matchMedia: () => ({ ...target, matches: false }),
        innerWidth: 1440,
        innerHeight: 900,
        setTimeout: setTimer,
        clearTimeout: (id: number) => timers.delete(id),
        setInterval: () => 0,
        clearInterval: () => undefined,
        requestAnimationFrame: (run: () => void) => frames.push(run),
        cancelAnimationFrame: () => undefined,
        dispatchEvent: () => true,
        open: vi.fn(),
    });
    vi.stubGlobal("document", {
        ...target,
        activeElement: null,
        body: { style: {} },
        documentElement: { style: {}, dataset: {} },
        querySelector: () => null,
        getElementById: () => null,
    });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const request: Request = {
            method: init?.method ?? "GET",
            url,
            body:
                typeof init?.body === "string"
                    ? JSON.parse(init.body)
                    : undefined,
        };
        requests.push(request);
        for (let index = handlers.length - 1; index >= 0; index -= 1) {
            const answer = handlers[index]?.(request);
            if (answer !== undefined) {
                // Each caller reads its own copy of the body.
                const response = await answer;
                return response.clone();
            }
        }
        return Response.json({}, { status: 503 });
    });

    return {
        history,
        location,
        requests,
        storage,
        /** A later handler wins over an earlier one. */
        answer(handler: (request: Request) => Answer) {
            handlers.push(handler);
        },
        sent(fragment: string, method = "GET") {
            return requests.filter(
                (request) =>
                    request.method === method && request.url.includes(fragment),
            );
        },
        runTimers() {
            const due = [...timers.values()];
            timers.clear();
            for (const run of due) run();
        },
        runFrames() {
            for (const run of frames.splice(0)) run();
        },
    };
}

/** An answer that is given only when the test says so. */
export function held() {
    let give: (response: Response) => void = () => undefined;
    const promise = new Promise<Response>((resolve) => {
        give = resolve;
    });
    return { promise, give };
}

export function mountPage(page: () => unknown) {
    const render = () => hooks.render(page);
    const update = async () => {
        for (let pass = 0; pass < 5; pass += 1) {
            render();
            await settle();
        }
    };
    const all = <T>(type: unknown) =>
        elements(render())
            .filter((element) => element.type === type)
            .map((element) => element.props as T);
    return {
        all,
        render,
        update,
        has: (type: unknown) => all(type).length > 0,
        props<T>(type: unknown): T {
            const found = all<T>(type)[0];
            if (!found) {
                const name = (type as { name?: string }).name ?? String(type);
                throw new Error(`${name} is not rendered`);
            }
            return found;
        },
        /** The first element carrying this attribute value. */
        find(attribute: string, value: string) {
            const found = elements(render()).find(
                (element) => element.props[attribute] === value,
            );
            return found?.props;
        },
    };
}
