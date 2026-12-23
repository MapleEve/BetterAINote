import { describe, expect, it, vi } from "vitest";
import { TagNameField } from "@/components/business/tag-name-field";

describe("tag name field", () => {
    it("saves on Enter, but not while a candidate is picked", () => {
        const onSubmit = vi.fn();
        const { onKeyDown } = TagNameField({
            "data-control": "name",
            disabled: false,
            label: "name",
            maxLength: 40,
            onChange: vi.fn(),
            onSubmit,
            placeholder: "",
            value: "周",
        }).props as { onKeyDown: (event: unknown) => void };
        const press = (key: string, keyCode: number, isComposing: boolean) =>
            onKeyDown({
                key,
                keyCode,
                nativeEvent: { isComposing },
                preventDefault: vi.fn(),
            });

        press("Enter", 229, true);
        press("Enter", 229, false);
        press("a", 65, false);
        expect(onSubmit).not.toHaveBeenCalled();
        press("Enter", 13, false);
        expect(onSubmit).toHaveBeenCalledOnce();
    });
});
