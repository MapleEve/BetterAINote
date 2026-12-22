import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    useId: () => "id",
}));
vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({ t: (key: string) => key }),
}));

import { AiRenamePreviewCard } from "@/features/recordings/components/ai-rename-preview-card";

type Props = Record<string, unknown> & { children?: ReactNode };

function findByLabel(node: ReactNode, label: string): Props | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findByLabel(child, label);
            if (match) return match;
        }
        return undefined;
    }
    if (!isValidElement<Props>(node)) return undefined;
    if (node.props["aria-label"] === label) return node.props;
    return findByLabel(node.props.children, label);
}

describe("AI rename apply button", () => {
    const apply = findByLabel(
        AiRenamePreviewCard({
            applyLabel: "Apply",
            filename: "New title",
            isApplying: false,
            isRegenerating: false,
            onApply: vi.fn(),
            title: "AI rename",
        }),
        "Apply",
    );

    it("ignores the repeats of a held Enter key, not the first press", () => {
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
    });
});
