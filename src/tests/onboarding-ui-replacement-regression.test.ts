import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SourceProvider } from "@/lib/data-sources/catalog";

const locale = vi.hoisted(() => ({ language: "zh-CN" as "zh-CN" | "en" }));

vi.mock("@/components/language-provider", async () => {
    const { translate } = await import("@/lib/i18n");
    return {
        useLanguage: () => ({
            language: locale.language,
            t: (key: string, values?: Record<string, string | number>) =>
                translate(locale.language, key, values),
        }),
    };
});

vi.mock("@/features/data-sources/use-onboarding-data-source", () => ({
    useOnboardingDataSource: () => ({
        connectedProvider: null,
        connectedProviders: [],
        connectedSourceLabel: null,
        connectSource: vi.fn().mockResolvedValue(true),
        currentDraft: {
            authMode: "token",
            baseUrl: "https://example.invalid",
        },
        currentProviderCatalog: { authModes: ["token"] },
        isSaving: false,
        provider: "plaud",
        providerFields: [],
        providerOptions: [
            { label: "Plaud", provider: "plaud" },
            { label: "TicNote", provider: "ticnote" },
        ],
        selectProvider: vi.fn(),
        setAuthMode: vi.fn(),
        setBaseUrl: vi.fn(),
        sourceLabel: "Plaud",
        unsavedProviders: [],
        updateField: vi.fn(),
        usesCustomServerSelector: true,
    }),
}));

vi.mock("@/lib/platform/browser-router", () => ({
    navigateAndRefreshBrowserRoute: vi.fn(),
    useBrowserRouteController: () => ({}),
}));

type OnboardingModule =
    typeof import("@/features/onboarding/components/onboarding-form");
let OnboardingForm: OnboardingModule["OnboardingForm"];
let TranscriptionStep: OnboardingModule["TranscriptionStep"];
let SpeakersStep: OnboardingModule["SpeakersStep"];
let FinishStep: OnboardingModule["FinishStep"];

beforeAll(async () => {
    ({ OnboardingForm, TranscriptionStep, SpeakersStep, FinishStep } =
        await import("@/features/onboarding/components/onboarding-form"));
});

afterEach(() => {
    locale.language = "zh-CN";
});

const noop = () => {};

function renderTranscriptionStep(connectedProviders: SourceProvider[]) {
    return renderToStaticMarkup(
        React.createElement(TranscriptionStep, {
            connectedProviders,
            defaultTranscriptionSource: null,
            isSaving: false,
            onBack: noop,
            onNext: noop,
            onSkip: noop,
            setDefaultTranscriptionSource: noop,
        }),
    );
}

function renderSpeakersStep(
    speakerName: string,
    speakerState: "idle" | "saving" | "saved" | "error",
) {
    return renderToStaticMarkup(
        React.createElement(SpeakersStep, {
            isSaving: false,
            onBack: noop,
            onNext: noop,
            onSkip: noop,
            setSpeakerName: noop,
            setSpeakerVoiceprint: noop,
            speakerName,
            speakerState,
            speakerVoiceprint: "",
        }),
    );
}

function renderFinishStep(
    props: Partial<React.ComponentProps<OnboardingModule["FinishStep"]>> = {},
) {
    return renderToStaticMarkup(
        React.createElement(FinishStep, {
            connectedSource: null,
            defaultTranscriptionSource: null,
            finishError: null,
            isFinishing: false,
            isSaving: false,
            onBack: noop,
            onFinish: noop,
            speakerName: "",
            speakerState: "idle",
            pendingSources: [],
            transcriptionChanged: false,
            ...props,
        }),
    );
}

describe("onboarding runtime render", () => {
    it("server-renders the semantic source step and loading state", () => {
        const html = renderToStaticMarkup(React.createElement(OnboardingForm));

        expect(html).toContain("<main");
        expect(html).toContain('aria-labelledby="onboarding-title"');
        expect(html).toContain('aria-busy="true"');
        expect(html).toContain('aria-label="上手步骤"');
        expect(html).toContain('aria-current="step"');
        expect(html).toContain("第 1 步 · 连接来源");
        expect(html).toContain("正在读取现有配置");
        expect(html).toContain("<fieldset");
        expect(html).toContain('aria-label="来源选项"');
        expect(html).toContain('aria-pressed="true"');
        // Loading the saved setup is not the same as connecting a source.
        expect(html).not.toContain("连接中...");
        expect(html).toContain("下一步");
    });

    it("only offers connected sources as the default transcript source", () => {
        const button = (html: string, label: string) =>
            html
                .match(/<button[^>]*>/g)
                ?.find((tag) => tag.includes(`aria-label="${label}"`));
        const partial = renderTranscriptionStep(["plaud", "ticnote"]);

        expect(button(partial, "TicNote · 已连接")).not.toContain(
            'disabled=""',
        );
        expect(button(partial, "钉钉 闪记 · 未连接")).toContain('disabled=""');
        expect(button(partial, "飞书妙记 · 未连接")).toContain('disabled=""');
        expect(partial).toContain("未连接的来源不能选");
        expect(
            renderTranscriptionStep([
                "dingtalk-a1",
                "ticnote",
                "feishu-minutes",
            ]),
        ).not.toContain("未连接的来源不能选");
    });

    it("reports what is really connected and saved", () => {
        expect(renderSpeakersStep("林梅", "idle")).toContain(
            "林梅 · 保存时创建",
        );
        expect(renderSpeakersStep("林梅", "saved")).toContain("林梅 · 已保存");

        expect(renderFinishStep().match(/未连接/g)).toHaveLength(2);
        const connected = renderFinishStep({
            connectedSource: { provider: "ticnote", authMode: "bearer" },
            defaultTranscriptionSource: "ticnote",
        });
        expect(connected).not.toContain("未连接");
        expect(connected.match(/TicNote/g)?.length).toBeGreaterThanOrEqual(2);
        expect(connected).toContain("，已保存");

        // Nothing chosen and nothing changed is not "waiting to be saved".
        expect(renderFinishStep()).not.toContain("待保存");
        expect(renderFinishStep({ transcriptionChanged: true })).toContain(
            "，待保存",
        );
        expect(
            renderFinishStep({ pendingSources: ["ticnote", "dingtalk-a1"] }),
        ).toMatch(/TicNote，待保存.*钉钉[^，]*，待保存/);
    });

    it("renders every step in English without leftover Chinese", () => {
        locale.language = "en";

        for (const html of [
            renderToStaticMarkup(React.createElement(OnboardingForm)),
            renderTranscriptionStep(["ticnote"]),
            renderSpeakersStep("", "idle"),
            renderSpeakersStep("Mei Lin", "saving"),
            renderFinishStep({
                connectedSource: { provider: "ticnote", authMode: "bearer" },
                defaultTranscriptionSource: "feishu-minutes",
                speakerName: "Mei Lin",
                speakerState: "error",
            }),
        ]) {
            expect(html).not.toMatch(/[\u4e00-\u9fff]/);
            // A missing key would render as the key itself.
            expect(html).not.toMatch(/onboarding\.[a-z]+/);
        }
    });

    it("server-renders native semantic controls without test-only SOT DOM", () => {
        const html = renderToStaticMarkup(React.createElement(OnboardingForm));

        expect(html).toContain('type="button"');
        expect(html).toContain('tabindex="-1"');
        expect(html).not.toContain(["data", "sot"].join("-"));
    });
});

describe("onboarding forbidden implementation delta", () => {
    it("does not reintroduce private visual maps, wrappers, or test attributes", () => {
        const source = readFileSync(
            new URL(
                "../features/onboarding/components/onboarding-form.tsx",
                import.meta.url,
            ),
            "utf8",
        );

        for (const forbidden of [
            ["onboardingCard", "Class", "Names"].join(""),
            "DEFAULT_SOURCE_SWATCH_CLASS_NAMES",
            ["Class", "Names"].join(""),
            "CLASS_NAME",
            "Styles",
            ["data", "sot"].join("-"),
            "style=",
            "PROVIDER_ICONS",
            "PROVIDER_ASSETS",
            "OnboardingFieldRow",
            "MatrixRow",
            "WizardActions",
        ]) {
            expect(source).not.toContain(forbidden);
        }
    });
});
