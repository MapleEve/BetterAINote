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
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import { OnboardingForm } from "@/features/onboarding/components/onboarding-form";
import { SourceStep } from "@/features/onboarding/components/source-step";
import { SpeakersStep } from "@/features/onboarding/components/speakers-step";
import { TranscriptionStep } from "@/features/onboarding/components/transcription-step";
import { hooks, settle } from "./helpers/hook-store";

const EXPANDED: unknown[] = [
    DataSourceFieldControl,
    SourceStep,
    SpeakersStep,
    TranscriptionStep,
];
const FACTORY = {
    autoTranscribe: true,
    defaultTranscriptionLanguage: null,
    defaultTranscriptionProvider: null as string | null,
};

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
    transcription = FACTORY,
} = {}) {
    const requests: Array<{ body: unknown; url: string }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (init?.method) {
            requests.push({ body: JSON.parse(String(init.body)), url });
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
        return Response.json(
            url === "/api/settings/transcription"
                ? transcription
                : { profiles: [] },
        );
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
        title: () =>
            textOf(
                page().find((item) => item.props.title)?.props
                    .title as ReactNode,
            ),
        transcriptionRequests: () =>
            requests
                .filter(({ url }) => url === "/api/settings/transcription")
                .map(({ body }) => body),
        type(value: string) {
            find<ComponentProps<typeof Input>>(
                Input,
                (props) => props.type === "password",
            ).onChange?.({ currentTarget: { value } } as never);
        },
    };
}

/**
 * The setup form without a DOM: the tests press the controls it renders.
 */
describe("default transcript source, from the page to the request", () => {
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

    it("seeds every default on the first run", async () => {
        const setup = openSetup();
        await setup.open();
        expect(setup.title()).toContain("第 1 步");
        setup.choose("ticnote");
        setup.type("Bearer e2e");
        await setup.press("下一步");
        expect(setup.title()).toContain("第 2 步");
        setup.choose("ticnote");
        await setup.press("下一步");

        expect(setup.title()).toContain("第 3 步");
        expect(setup.requests[0]).toMatchObject({
            body: { enabled: true, provider: "ticnote" },
            url: "/api/data-sources",
        });
        expect(setup.transcriptionRequests()).toEqual([
            {
                autoTranscribe: true,
                defaultTranscriptionLanguage: "zh",
                defaultTranscriptionProvider: "ticnote",
            },
        ]);
    });

    const returning = {
        connected: ["ticnote", "feishu-minutes"],
        transcription: {
            autoTranscribe: false,
            defaultTranscriptionLanguage: "ja" as never,
            defaultTranscriptionProvider: "ticnote",
        },
    };

    it("sends nothing on skip and drops the unsaved choice", async () => {
        const setup = openSetup(returning);
        await setup.open();
        await setup.press("返回");
        expect(setup.title()).toContain("第 2 步");
        setup.choose("feishu-minutes");
        await setup.press("跳过");

        expect(setup.title()).toContain("第 3 步");
        expect(setup.requests).toEqual([]);

        // The stored source is chosen again, so going on sends nothing either.
        await setup.press("返回");
        await setup.press("下一步");
        expect(setup.title()).toContain("第 3 步");
        expect(setup.requests).toEqual([]);
    });

    it("sends only the source when a returning user changes it", async () => {
        const setup = openSetup(returning);
        await setup.open();
        await setup.press("返回");
        setup.choose("feishu-minutes");
        await setup.press("下一步");

        expect(setup.title()).toContain("第 3 步");
        expect(setup.requests).toEqual([
            {
                body: { defaultTranscriptionProvider: "feishu-minutes" },
                url: "/api/settings/transcription",
            },
        ]);
    });
});
