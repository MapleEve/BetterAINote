import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
    AiRenamePanel,
    type AiRenamePanelProps,
} from "@/components/business/ai-rename-panel";

const run = (label: string, busy = false) => ({ busy, label, onRun: vi.fn() });

function props(change: Partial<AiRenamePanelProps> = {}): AiRenamePanelProps {
    return {
        apply: run("应用"),
        cancelLabel: "取消",
        closeLabel: "关闭预览",
        label: "建议标题",
        message: "说明",
        onClose: vi.fn(),
        regenerate: run("重新生成"),
        review: {
            newLabel: "新标题",
            oldLabel: "原标题",
            oldTitle: "weekly-sync.m4a",
        },
        state: "preview",
        suggestion: "Q2 产品策略对齐",
        title: "AI 标题预览",
        ...change,
    };
}

const render = (change?: Partial<AiRenamePanelProps>) =>
    renderToStaticMarkup(createElement(AiRenamePanel, props(change)));

/** The opening tag of the button with this text. */
const button = (html: string, label: string) =>
    html.match(
        new RegExp(`(<button[^>]*>)(?:<svg(?:(?!</svg>).)*</svg>)?${label}<`),
    )?.[1];

function findApply(node: ReactNode): Record<string, unknown> | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findApply(child);
            if (match) return match;
        }
        return undefined;
    }
    if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
    if ("onClickCapture" in node.props) {
        return node.props as Record<string, unknown>;
    }
    return findApply(node.props.children);
}

describe("AI rename panel", () => {
    it("only lets a suggestion be applied", () => {
        for (const state of ["preview", "review"] as const) {
            expect(button(render({ state }), "应用")).not.toContain("disabled");
        }
        for (const state of ["loading", "error", "unavailable"] as const) {
            expect(button(render({ state }), "应用")).toContain('disabled=""');
        }
    });

    it("says it is working while a title is being made", () => {
        const html = render({
            message: "生成中",
            regenerate: run("重新生成", true),
            state: "loading",
        });
        expect(html).toContain("生成中");
        expect(button(html, "重新生成")).toMatch(
            /(?=.*aria-busy="true")(?=.*disabled="")/,
        );
    });

    it("shows both titles before the change is confirmed", () => {
        const html = render({ state: "review" });
        for (const text of [
            "原标题",
            "weekly-sync.m4a",
            "新标题",
            "Q2 产品策略对齐",
        ]) {
            expect(html).toContain(text);
        }
    });

    it("announces failures and offers another try unless the service is missing", () => {
        const failed = render({ message: "生成失败", state: "error" });
        expect(failed).toMatch(/role="alert"[\s\S]*生成失败/);
        expect(button(failed, "重新生成")).not.toContain("disabled");

        const missing = render({ hint: "前往设置", state: "unavailable" });
        expect(missing).toContain("前往设置");
        expect(button(missing, "重新生成")).toBeUndefined();
    });

    it("cannot be left while the title is being written", () => {
        const html = render({ apply: run("应用", true) });
        expect(button(html, "取消")).toContain('disabled=""');
        expect(html).toMatch(
            /<button(?=[^>]*aria-label="关闭预览")(?=[^>]*disabled="")[^>]*>/,
        );
    });

    it("takes one press as one step", () => {
        const apply = findApply(AiRenamePanel(props()));
        const press = (repeat: boolean) => {
            const preventDefault = vi.fn();
            (apply?.onKeyDown as (event: unknown) => void)({
                preventDefault,
                repeat,
            });
            return preventDefault.mock.calls.length;
        };
        expect(press(false)).toBe(0);
        expect(press(true)).toBe(1);

        const click = (detail: number) => {
            const stopPropagation = vi.fn();
            (apply?.onClickCapture as (event: unknown) => void)({
                detail,
                stopPropagation,
            });
            return stopPropagation.mock.calls.length;
        };
        expect(click(1)).toBe(0);
        expect(click(2)).toBe(1);
    });
});
