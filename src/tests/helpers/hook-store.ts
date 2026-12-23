/**
 * React hooks on a small store, to run hooks and pages without a DOM. A test
 * file mocks "react" with `hooks.react` and renders through `hooks.render`.
 */
function createHookStore() {
    type Slot = { deps?: unknown[]; value: unknown };
    let slots: Slot[] = [];
    let cursor = 0;
    let effects: Array<() => unknown> = [];
    const same = (a?: unknown[], b?: unknown[]) =>
        a !== undefined &&
        b !== undefined &&
        a.length === b.length &&
        a.every((value, index) => Object.is(value, b[index]));
    const slot = (create: () => unknown) => {
        const index = cursor++;
        slots[index] ??= { value: create() };
        return slots[index];
    };
    const useMemo = (create: () => unknown, deps?: unknown[]) => {
        const current = slot(() => undefined);
        if (!same(current.deps, deps)) {
            current.value = create();
            current.deps = deps;
        }
        return current.value;
    };
    return {
        react: {
            useCallback: (callback: unknown, deps?: unknown[]) =>
                useMemo(() => callback, deps),
            useEffect: (effect: () => unknown, deps?: unknown[]) => {
                const current = slot(() => undefined);
                if (same(current.deps, deps)) return;
                current.deps = deps;
                effects.push(effect);
            },
            useMemo,
            useRef: (initial: unknown) =>
                slot(() => ({ current: initial })).value,
            useState: (initial: unknown) => {
                const current = slot(() =>
                    typeof initial === "function" ? initial() : initial,
                );
                // One setter for good: effects depend on it.
                const set = useMemo(
                    () => (next: unknown) => {
                        current.value =
                            typeof next === "function"
                                ? next(current.value)
                                : next;
                    },
                    [],
                );
                return [current.value, set];
            },
        },
        render<T>(component: () => T) {
            cursor = 0;
            const result = component();
            for (const effect of effects.splice(0)) effect();
            return result;
        },
        reset() {
            slots = [];
            effects = [];
        },
    };
}

export const hooks = createHookStore();

/** Lets requests answer and their state settle. */
export async function settle() {
    for (let turn = 0; turn < 10; turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}
