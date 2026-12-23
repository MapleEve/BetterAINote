import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    useId: () => "id",
}));

import {
    TagManagerPanel,
    type TagManagerPanelProps,
} from "@/components/business/tag-manager-panel";

function findInput(node: ReactNode): Record<string, unknown> | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findInput(child);
            if (match) return match;
        }
        return undefined;
    }
    if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
    if ("maxLength" in node.props) return node.props as Record<string, unknown>;
    return findInput(node.props.children);
}

const common = {
    draft: { color: "purple" as const, icon: "grid" as const, name: "周" },
    labels: {} as TagManagerPanelProps["labels"],
    maxNameLength: 40,
    onCancel: vi.fn(),
    onClose: vi.fn(),
    onDraftChange: vi.fn(),
    submittable: true,
    title: "tags",
};

describe("tag name field", () => {
    it.each([
        [
            "new",
            {
                available: [],
                editingCatalog: false,
                onEditTag: vi.fn(),
                onToggleEditing: vi.fn(),
                onToggleTag: vi.fn(),
                selected: [],
                view: "manage" as const,
            },
        ],
        ["edited", { onDelete: vi.fn(), view: "edit" as const }],
    ])("saves a %s tag on Enter, but not while a candidate is picked", (_name, view) => {
        const onSubmit = vi.fn();
        const input = findInput(
            TagManagerPanel({ ...common, ...view, onSubmit }),
        );
        const press = (event: { isComposing: boolean; keyCode: number }) =>
            (input?.onKeyDown as (event: unknown) => void)({
                key: "Enter",
                keyCode: event.keyCode,
                nativeEvent: { isComposing: event.isComposing },
                preventDefault: vi.fn(),
            });

        press({ isComposing: true, keyCode: 229 });
        press({ isComposing: false, keyCode: 229 });
        expect(onSubmit).not.toHaveBeenCalled();
        press({ isComposing: false, keyCode: 13 });
        expect(onSubmit).toHaveBeenCalledOnce();
    });
});
