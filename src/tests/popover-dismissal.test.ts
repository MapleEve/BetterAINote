import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    type PopoverDismissal,
    popoverDismissal,
} from "@/components/ui/popover-dismissal";

class TestElement {}

describe("leaving a popover", () => {
    beforeEach(() => vi.stubGlobal("Element", TestElement));
    afterEach(() => vi.unstubAllGlobals());

    const setup = (change: Partial<PopoverDismissal> = {}) => {
        const onClose = vi.fn();
        const opener = new TestElement() as unknown as Element;
        const handlers = popoverDismissal({
            isInsideOpener: (target) => target === opener,
            onClose,
            open: true,
            ...change,
        });
        return {
            pressEscape: (isComposing = false) =>
                handlers.onEscapeKeyDown({
                    isComposing,
                    preventDefault: vi.fn(),
                }),
            onClose,
            opener,
            press: (target: unknown = new TestElement()) =>
                handlers.onPointerDownOutside({
                    preventDefault: vi.fn(),
                    target: target as EventTarget,
                }),
        };
    };

    it("gives the focus back on Escape only", () => {
        const { pressEscape, onClose, press } = setup();
        pressEscape();
        press();
        expect(onClose.mock.calls).toEqual([[true], [false]]);
    });

    it("leaves the opener, a running save and an input method alone", () => {
        const { pressEscape, onClose, opener, press } = setup();
        press(opener);
        pressEscape(true);
        expect(onClose).not.toHaveBeenCalled();

        const locked = setup({ isLocked: () => true });
        locked.pressEscape();
        locked.press();
        expect(locked.onClose).not.toHaveBeenCalled();

        const step = setup({ onEscape: () => true });
        step.pressEscape();
        expect(step.onClose).not.toHaveBeenCalled();
    });

    it("does nothing while the popover is already closing", () => {
        const onEscape = vi.fn();
        const { pressEscape, onClose, press } = setup({
            onEscape,
            open: false,
        });
        pressEscape();
        press();
        expect(onClose).not.toHaveBeenCalled();
        expect(onEscape).not.toHaveBeenCalled();
    });
});
