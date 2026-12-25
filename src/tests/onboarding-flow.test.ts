import {
    Children,
    type ComponentProps,
    isValidElement,
    type ReactElement,
    type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/platform/browser-router", () => ({
    navigateAndRefreshBrowserRoute: vi.fn(),
    useBrowserRouteController: () => ({}),
}));
vi.mock("@/components/language-provider", async () => {
    const { translate } = await import("@/lib/i18n");
    return {
        useLanguage: () => ({
            language: "zh-CN",
            t: (key: string, values?: Record<string, string | number>) =>
                translate("zh-CN", key, values),
        }),
    };
});

import { SettingsButton } from "@/components/business/settings-actions";
import { Input } from "@/components/ui/input";
import { OptionRow, OptionRowGroup } from "@/components/ui/option-row";
import type { StepProgress } from "@/components/ui/step-progress";
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import { FinishStep } from "@/features/onboarding/components/finish-step";
import { OnboardingForm } from "@/features/onboarding/components/onboarding-form";
import { SourceStep } from "@/features/onboarding/components/source-step";
import { SpeakersStep } from "@/features/onboarding/components/speakers-step";
import { hooks, settle } from "./helpers/hook-store";

const EXPANDED: unknown[] = [
    DataSourceFieldControl,
    FinishStep,
    SourceStep,
    SpeakersStep,
];

function flatten(node: ReactNode): ReactElement<Record<string, unknown>>[] {
    return Children.toArray(node).flatMap((child) => {
        if (!isValidElement<Record<string, unknown>>(child)) return [];
        const inner = EXPANDED.includes(child.type)
            ? (child.type as (props: unknown) => ReactNode)(child.props)
            : (child.props.children as ReactNode);
        return [child, ...flatten(inner)];
    });
}

const textOf = (node: ReactNode): string =>
    Children.toArray(node)
        .map((child) =>
            isValidElement<{ children?: ReactNode }>(child)
                ? textOf(child.props.children)
                : String(child),
        )
        .join("");

function openSetup({
    connected = [] as string[],
    profiles = [] as Array<{
        displayName: string;
        voiceprintRef?: string | null;
    }>,
} = {}) {
    const requests: Array<{ body?: unknown; method: string; url: string }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        requests.push({
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            method,
            url,
        });
        if (init?.method) {
            if (url === "/api/speakers/profiles") {
                const payload = JSON.parse(String(init.body)) as {
                    displayName: string;
                    voiceprintRef?: string | null;
                };
                return Response.json({
                    profile: {
                        displayName: payload.displayName,
                        voiceprintRef: payload.voiceprintRef ?? null,
                    },
                });
            }
            return Response.json({});
        }
        if (url === "/api/data-sources") {
            return Response.json({
                sources: connected.map((provider) => ({
                    connected: true,
                    provider,
                })),
            });
        }
        if (url === "/api/speakers/profiles") {
            return Response.json({ profiles });
        }
        throw new Error(`Unexpected onboarding fetch: ${url}`);
    });

    const page = () => flatten(hooks.render(() => OnboardingForm({})));
    const find = <Props>(type: unknown, matches: (props: Props) => boolean) => {
        const element = page().find(
            (item) => item.type === type && matches(item.props as Props),
        );
        if (!element) throw new Error("The control is not on the page");
        return element.props as Props;
    };

    return {
        choose(value: string) {
            const row = find<ComponentProps<typeof OptionRow>>(
                OptionRow,
                (props) => props.value === value,
            );
            expect(row.disabled).toBeFalsy();
            find<ComponentProps<typeof OptionRowGroup>>(
                OptionRowGroup,
                () => true,
            ).onValueChange(value);
        },
        async open() {
            page();
            await settle();
        },
        async press(label: string) {
            const button = find<ComponentProps<typeof SettingsButton>>(
                SettingsButton,
                (props) => textOf(props.children) === label,
            );
            expect(button.disabled).toBeFalsy();
            button.onClick?.({} as never);
            await settle();
        },
        requests,
        steps: () => {
            const progress = page().find((item) => item.props.progress)?.props
                .progress as ReactElement<ComponentProps<typeof StepProgress>>;
            return progress.props.steps;
        },
        title: () =>
            textOf(
                page().find((item) => item.props.title)?.props
                    .title as ReactNode,
            ),
        typeById(id: string, value: string) {
            find<ComponentProps<typeof Input>>(
                Input,
                (props) => props.id === id,
            ).onChange?.({
                currentTarget: { value },
                target: { value },
            } as never);
        },
    };
}

describe("three-step onboarding flow", () => {
    beforeEach(() => {
        hooks.reset();
        vi.stubGlobal("window", {
            cancelAnimationFrame: () => {},
            requestAnimationFrame: () => 0,
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("walks source -> speakers -> finish in three steps without touching transcription settings", async () => {
        const setup = openSetup();
        await setup.open();

        expect(setup.steps()).toEqual([
            "第 1 步 · 连接来源",
            "第 2 步 · 说话人设置",
            "第 3 步 · 完成",
        ]);
        expect(setup.title()).toBe("第 1 步 · 连接来源");

        setup.choose("ticnote");
        setup.typeById("source-secret", "Bearer e2e");
        await setup.press("下一步");

        expect(setup.title()).toBe("第 2 步 · 说话人设置");
        setup.typeById("speaker-name", "林梅");
        await setup.press("保存并继续");

        expect(setup.title()).toBe("第 3 步 · 完成");
        expect(
            setup.requests.some(
                ({ url }) => url === "/api/settings/transcription",
            ),
        ).toBe(false);
        expect(setup.requests.filter(({ method }) => method !== "GET")).toEqual(
            [
                {
                    body: expect.objectContaining({
                        enabled: true,
                        provider: "ticnote",
                    }),
                    method: "PUT",
                    url: "/api/data-sources",
                },
                {
                    body: { displayName: "林梅" },
                    method: "POST",
                    url: "/api/speakers/profiles",
                },
            ],
        );
    });

    it("restores a user with a connected source and no speaker directly to step 2", async () => {
        const setup = openSetup({ connected: ["ticnote"] });
        await setup.open();

        expect(setup.title()).toBe("第 2 步 · 说话人设置");
        await setup.press("跳过");
        expect(setup.title()).toBe("第 3 步 · 完成");
        expect(setup.requests.filter(({ method }) => method !== "GET")).toEqual(
            [],
        );
    });

    it("restores a user with both a connected source and speaker directly to step 3", async () => {
        const setup = openSetup({
            connected: ["ticnote"],
            profiles: [{ displayName: "林梅", voiceprintRef: "vp-1" }],
        });
        await setup.open();

        expect(setup.title()).toBe("第 3 步 · 完成");
    });
});
