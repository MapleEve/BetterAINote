import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Pages arrange components; how a control looks is decided inside
 * src/components. This finds appearance that leaked into the page layer.
 */
const ROOTS = ["src/app", "src/features"];
const SHELL = "src/components";

/**
 * Not rebuilt on the shared components yet. Remove an entry once its file is
 * clean: the test fails when an entry is no longer needed.
 */
const PENDING = [
    "src/components/app-route-shell.tsx",
    "src/features/auth/components/login-form.tsx",
    "src/features/recordings/components/source-report-panel.tsx",
    "src/features/recordings/components/transcription-section.tsx",
    "src/features/recordings/components/transcription-skeletons.tsx",
    "src/features/recordings/workstation.tsx",
];

const COLOR_OR_SIZE =
    /^(?:text-(?!(?:left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$)|(?:bg|font|animate|leading|tracking|ring|fill|stroke|from|via|to|decoration|caret|accent|backdrop|drop-shadow|blur)-|(?:border(?!-(?:collapse|separate|spacing))|rounded|shadow|outline|ring|italic|uppercase|lowercase|capitalize|underline)(?:-|$))/;
const ARBITRARY =
    /^\[(?:color|background|border|box-shadow|font|letter-spacing|line-height|outline|fill|stroke)[\w-]*:/;
const ARBITRARY_PADDING = /^\[padding[\w-]*:/;
const PADDING = /^p[xytrbse]?-/;
const STYLE_KEYS =
    /^(?:background|color|border(?!Spacing)|boxShadow|font|letterSpacing|lineHeight|outline|padding|fill|stroke)/;
const NATIVE_CONTROLS = new Set(["button", "input", "select", "textarea"]);
/** Their arguments are class lists; those of any other call are not. */
const CLASS_CALLS = /^(?:cn|clsx|cva|twMerge)$/;

/** Drops variants such as `hover:` or `[&>svg]:`, keeping colons in brackets. */
function utilityOf(token: string) {
    let depth = 0;
    let start = 0;
    for (let index = 0; index < token.length; index += 1) {
        const char = token[index];
        if (char === "[" || char === "(") depth += 1;
        else if (char === "]" || char === ")") depth -= 1;
        else if (char === ":" && depth === 0) start = index + 1;
    }
    return token.slice(start).replace(/^[!-]+/, "");
}

export function findAppearance(fileName: string, code: string) {
    const source = ts.createSourceFile(
        fileName,
        code,
        ts.ScriptTarget.Latest,
        true,
        // A generic in a .ts file is not the start of a JSX element.
        fileName.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
    );
    const found: string[] = [];
    const report = (node: ts.Node, what: string) => {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${fileName}:${line + 1} ${what}`);
    };
    const checkText = (node: ts.Node, text: string, isControl: boolean) => {
        for (const token of text.split(/\s+/)) {
            const utility = utilityOf(token);
            if (
                COLOR_OR_SIZE.test(utility) ||
                ARBITRARY.test(utility) ||
                (isControl &&
                    (PADDING.test(utility) || ARBITRARY_PADDING.test(utility)))
            ) {
                report(node, token);
            }
        }
    };
    /** Whether the text is a class list by where it stands. */
    const isOtherText = (node: ts.Node): boolean => {
        const { parent } = node;
        if (ts.isBinaryExpression(parent)) {
            return /^[!=]==?$/.test(parent.operatorToken.getText());
        }
        if (ts.isCallExpression(parent)) {
            return !CLASS_CALLS.test(parent.expression.getText());
        }
        if (ts.isJsxAttribute(parent)) {
            return !/class/i.test(parent.name.getText());
        }
        return (
            ts.isElementAccessExpression(parent) ||
            ts.isLiteralTypeNode(parent) ||
            ts.isCaseClause(parent) ||
            ts.isImportDeclaration(parent) ||
            ts.isExportDeclaration(parent) ||
            (ts.isPropertyName(node) &&
                "name" in parent &&
                parent.name === node)
        );
    };
    /** The control a class list is written on, if it is written on one. */
    const isOnControl = (node: ts.Node) => {
        for (let at = node.parent; at; at = at.parent) {
            if (ts.isJsxAttribute(at)) {
                const tag = at.parent.parent.tagName.getText();
                return /^[A-Z]/.test(tag) || NATIVE_CONTROLS.has(tag);
            }
            if (ts.isJsxElement(at) || ts.isStatement(at)) return false;
        }
        return false;
    };
    const checkStyle = (node: ts.Node) => {
        if (ts.isObjectLiteralExpression(node)) {
            for (const property of node.properties) {
                const key = (property.name?.getText() ?? "").replace(
                    /^["']|["']$/g,
                    "",
                );
                if (STYLE_KEYS.test(key)) report(property, `style.${key}`);
            }
        }
        ts.forEachChild(node, checkStyle);
    };
    const visit = (node: ts.Node) => {
        if (
            ts.isImportDeclaration(node) &&
            ts.isStringLiteral(node.moduleSpecifier) &&
            node.moduleSpecifier.text.startsWith("@radix-ui/")
        ) {
            report(node, node.moduleSpecifier.text);
        }
        if (
            (ts.isJsxOpeningElement(node) ||
                ts.isJsxSelfClosingElement(node)) &&
            NATIVE_CONTROLS.has(node.tagName.getText())
        ) {
            report(node, `<${node.tagName.getText()}>`);
        }
        if (
            ts.isJsxAttribute(node) &&
            node.initializer &&
            node.name.getText() === "style"
        ) {
            checkStyle(node.initializer);
        }
        if (
            (ts.isStringLiteralLike(node) && !isOtherText(node)) ||
            ts.isTemplateHead(node) ||
            ts.isTemplateMiddleOrTemplateTail(node)
        ) {
            checkText(node, node.text, isOnControl(node));
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

function pageFiles() {
    // Files directly in src/components are page frames and providers.
    const shell = readdirSync(SHELL)
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => path.posix.join(SHELL, file));
    return ROOTS.flatMap((root) =>
        readdirSync(root, { recursive: true, encoding: "utf8" })
            .filter((file) => /\.tsx?$/.test(file))
            .map((file) => path.posix.join(root, file)),
    )
        .concat(shell)
        .filter((file) => !file.startsWith("src/app/dev/"));
}

describe("appearance stays inside components", () => {
    const results = new Map(
        pageFiles().map((file) => [
            file,
            findAppearance(file, readFileSync(file, "utf8")),
        ]),
    );

    it("keeps rebuilt pages free of control styling and Radix imports", () => {
        const leaks = [...results]
            .filter(([file]) => !PENDING.includes(file))
            .flatMap(([, found]) => found);
        expect(leaks).toEqual([]);
    });

    it("reads the hooks and helpers of the page layer too", () => {
        expect([...results.keys()]).toContain(
            "src/features/dashboard/use-source-rows.ts",
        );
        expect(
            findAppearance("x.ts", 'export const ROW = "rounded-lg";'),
        ).toEqual(["x.ts:1 rounded-lg"]);
    });

    it("keeps style sheets out of the page layer", () => {
        expect(
            ROOTS.flatMap((root) =>
                readdirSync(root, { recursive: true, encoding: "utf8" })
                    .filter((file) => file.endsWith(".module.css"))
                    .map((file) => path.posix.join(root, file)),
            ).filter((file) => !file.startsWith("src/app/dev/")),
        ).toEqual([]);
    });

    it("drops files from the pending list once they are clean", () => {
        expect(
            PENDING.filter(
                (file) => !existsSync(file) || !results.get(file)?.length,
            ),
        ).toEqual([]);
    });

    it.each([
        ['<Button className="mt-2 px-4" />', ["px-4"]],
        [
            '<div className="hover:bg-[var(--x)] flex" />',
            ["hover:bg-[var(--x)]"],
        ],
        ['<b className={cn("w-4", on && "text-red-500")} />', ["text-red-500"]],
        ['const ROW_CLASS_NAME = "grid rounded-lg";', ["rounded-lg"]],
        ['<div style={{ color: "red", width: 4 }} />', ["style.color"]],
        [
            'import * as P from "@radix-ui/react-popover";',
            ["@radix-ui/react-popover"],
        ],
        ['const tone = "bg-red-500";', ["bg-red-500"]],
        ['const T = { a: "text-lg" };', ["text-lg"]],
        ['<b {...{ className: "bg-white" }} />', ["bg-white"]],
        ['<X contentProps={{ className: "border" }} />', ["border"]],
        ['<b className="[color:red]" />', ["[color:red]"]],
        ['<X className="![padding:4px]" />', ["![padding:4px]"]],
        ['<b style={on ? { "color": "red" } : {}} />', ["style.color"]],
        ["<button />", ["<button>"]],
    ])("reports %s", (code, expected) => {
        expect(
            findAppearance("x.tsx", code).map((line) =>
                line.slice(line.indexOf(" ") + 1),
            ),
        ).toEqual(expected);
    });

    it.each([
        '<div className="flex gap-2 px-4 text-left truncate" />',
        '<Panel className="flex-1 mt-3 max-[861px]:hidden" />',
        '<i className={state === "text-only" ? "w-4" : undefined} />',
        "<div style={{ width: size }} />",
        '<table className="border-collapse border-spacing-0" />',
        'const isFont = key.includes("font-x");',
        'const text = map["text-only"];',
        '<X data-kind="text-only" />',
    ])("allows layout in %s", (code) => {
        expect(findAppearance("x.tsx", code)).toEqual([]);
    });
});

describe("stacking order", () => {
    const read = (file: string) =>
        readFileSync(path.join(process.cwd(), "src", file), "utf8");
    const layer = (file: string) => {
        const token = read(file).match(/z-index: var\((--z-[\w-]+)\)/)?.[1];
        const value = read("app/globals.css").match(
            new RegExp(`${token}: (\\d+);`),
        )?.[1];
        return Number(value);
    };

    it.each([
        "dropdown-menu",
        "popover",
        "select",
    ])("opens a %s above the dialog it sits in", (menu) => {
        expect(layer(`components/ui/${menu}.module.css`)).toBeGreaterThan(
            layer("components/ui/dialog.module.css"),
        );
    });
});

describe("popover sizes", () => {
    // The bundler decides which sheet comes last, and that changes with the
    // import graph. A size must not depend on it.
    it("are not contested by the popover's own default", () => {
        const sheet = (file: string) =>
            readFileSync(`src/components/${file}`, "utf8").replace(
                /\/\*[\s\S]*?\*\//g,
                "",
            );
        const properties = (css: string, selector: RegExp) =>
            new Set(
                [...css.matchAll(selector)].flatMap(([, body]) =>
                    [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map(
                        ([, property]) => property,
                    ),
                ),
            );
        const sized = properties(
            sheet("business/overlay-size.module.css"),
            /\.[\w-]+\s*\{([^}]*)\}/g,
        );
        const own = properties(
            sheet("ui/popover.module.css"),
            /(?:^|[{}])\s*\.surface\s*\{([^}]*)\}/g,
        );
        const contested = [...own].filter((property) => sized.has(property));
        expect(sized).toContain("width");
        expect(contested).toEqual([]);
    });
});

/**
 * CSS Modules renames every animation it sees. A name from globals.css has to
 * be written as `global(name)`, or the animation silently never runs.
 */
export function findBrokenAnimations(css: string, globals: string) {
    const namesIn = (text: string) =>
        new Set(
            [...text.matchAll(/@keyframes\s+([\w-]+)/g)].map(
                ([, name]) => name,
            ),
        );
    const shared = namesIn(globals);
    const own = namesIn(css);
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
    return [...plain.matchAll(/(?:^|[;{\s])animation(?:-name)?:\s*([^;}]+)/g)]
        .flatMap(([, value]) => value.split(/,(?![^(]*\))/))
        .map((value) => value.trim())
        .filter((value) => {
            const reference = value.match(/global\(([\w-]+)\)/);
            if (reference) return !shared.has(reference[1]);
            if (/^(?:none|inherit|initial|unset|revert)$/.test(value)) {
                return false;
            }
            return !value.split(/\s+/).some((word) => own.has(word));
        });
}

describe("component animations", () => {
    const globals = readFileSync("src/app/globals.css", "utf8");

    it("only uses animations that exist under the name it asks for", () => {
        const broken = readdirSync("src", { recursive: true, encoding: "utf8" })
            .filter((file) => file.endsWith(".module.css"))
            .flatMap((file) =>
                findBrokenAnimations(
                    readFileSync(path.join("src", file), "utf8"),
                    globals,
                ).map((value) => `${file} ${value}`),
            );
        expect(broken).toEqual([]);
    });

    it.each([
        [".a { animation: spin 1s; }", ["spin 1s"]],
        [".a { animation: global(missing) 1s; }", ["global(missing) 1s"]],
        [".a { animation: global(spin) 1s var(--ease); }", []],
        ["@keyframes own { to { top: 0 } } .a { animation: own 1s; }", []],
        [".a { animation: none; }", []],
    ])("checks %s", (css, expected) => {
        expect(findBrokenAnimations(css, "@keyframes spin { }")).toEqual(
            expected,
        );
    });
});
