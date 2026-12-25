import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DATA_SOURCE_CATALOG } from "@/lib/data-sources/catalog";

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

type FinishStepProps = React.ComponentProps<
    typeof import("@/features/onboarding/components/finish-step")["FinishStep"]
>;
let OnboardingForm: typeof import("@/features/onboarding/components/onboarding-form")["OnboardingForm"];
let SourceStep: typeof import("@/features/onboarding/components/source-step")["SourceStep"];
let SpeakersStep: typeof import("@/features/onboarding/components/speakers-step")["SpeakersStep"];
let FinishStep: typeof import("@/features/onboarding/components/finish-step")["FinishStep"];

beforeAll(async () => {
    [{ OnboardingForm }, { SourceStep }, { SpeakersStep }, { FinishStep }] =
        await Promise.all([
            import("@/features/onboarding/components/onboarding-form"),
            import("@/features/onboarding/components/source-step"),
            import("@/features/onboarding/components/speakers-step"),
            import("@/features/onboarding/components/finish-step"),
        ]);
});

afterEach(() => {
    locale.language = "zh-CN";
});

const noop = () => {};
const text = (html: string) => html.replaceAll("<!-- -->", "");

function renderSourceStep(isSaving = false) {
    return renderToStaticMarkup(
        React.createElement(SourceStep, {
            connectedProviders: ["ticnote"],
            currentDraft: {
                authMode: "bearer",
                baseUrl: "https://example.invalid",
                config: {},
                secrets: {},
            },
            currentProviderCatalog: DATA_SOURCE_CATALOG.plaud,
            isConnecting: false,
            isSaving,
            onNext: noop,
            provider: "plaud",
            providerFields: [],
            providerOptions: [
                { label: "Plaud", provider: "plaud" },
                { label: "TicNote", provider: "ticnote" },
            ],
            selectProvider: noop,
            setAuthMode: noop,
            setBaseUrl: noop,
            updateField: noop,
            usesCustomServerSelector: true,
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

function renderFinishStep(props: Partial<FinishStepProps> = {}) {
    return renderToStaticMarkup(
        React.createElement(FinishStep, {
            connectedSource: null,
            finishError: null,
            isFinishing: false,
            isSaving: false,
            onBack: noop,
            onFinish: noop,
            pendingSources: [],
            speakerName: "",
            speakerState: "idle",
            ...props,
        }),
    );
}

describe("onboarding runtime render", () => {
    it("server-renders the three-step progress bar and loading state", () => {
        const html = renderToStaticMarkup(React.createElement(OnboardingForm));

        expect(html).toContain("<main");
        expect(html).toContain('aria-labelledby="onboarding-step-title"');
        expect(html).toContain('aria-busy="true"');
        expect(html).toContain('aria-label="上手步骤"');
        expect(html).toContain('aria-current="step"');
        expect(html).toContain('aria-label="第 1 步 · 连接来源"');
        expect(html).toContain('aria-label="第 2 步 · 说话人设置"');
        expect(html).toContain('aria-label="第 3 步 · 完成"');
        expect(html).not.toContain("第 4 步");
        expect(html).toContain("正在读取现有配置");
        // Loading the saved setup is not the same as connecting a source.
        expect(html).not.toContain("连接中...");
    });

    it("lists every source beside the fields of the chosen one", () => {
        const html = renderSourceStep();

        expect(html).toContain('aria-label="来源选项"');
        expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
        expect(html.match(/aria-checked="false"/g)).toHaveLength(1);
        expect(text(html)).toContain("Plaud · 未连接");
        expect(text(html)).toContain("TicNote · 已连接");
        expect(html).toContain("下一步");
        // Choosing a source to connect is the point, so none is locked.
        expect(html).not.toContain('disabled=""');
        expect(renderSourceStep(true)).toMatch(
            /<button(?=[^>]*data-slot="option-row")(?=[^>]*disabled="")/,
        );
    });

    it("reports what is really connected and saved in the finish summary", () => {
        expect(renderSpeakersStep("林梅", "idle")).toContain(
            "林梅 · 保存时创建",
        );
        expect(renderSpeakersStep("林梅", "saved")).toContain("林梅 · 已保存");

        expect(renderFinishStep().match(/未连接/g)).toHaveLength(2);
        const connected = renderFinishStep({
            connectedSource: { provider: "ticnote", authMode: "bearer" },
            speakerName: "林梅",
            speakerState: "saved",
        });
        expect(connected).not.toContain("未连接");
        expect(connected).toContain("TicNote");
        expect(connected).not.toContain("默认转写");
        expect(connected).toContain("，已保存");

        expect(renderFinishStep()).not.toContain("待保存");
        expect(
            renderFinishStep({ pendingSources: ["ticnote", "dingtalk-a1"] }),
        ).toMatch(/TicNote，待保存.*钉钉[^，]*，待保存/);
    });

    it("renders every step in English without leftover Chinese", () => {
        locale.language = "en";

        for (const html of [
            renderToStaticMarkup(React.createElement(OnboardingForm)),
            renderSourceStep(),
            renderSpeakersStep("", "idle"),
            renderSpeakersStep("Mei Lin", "saving"),
            renderFinishStep({
                connectedSource: { provider: "ticnote", authMode: "bearer" },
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
        expect(html).not.toContain(["data", "sot"].join("-"));
    });
});
