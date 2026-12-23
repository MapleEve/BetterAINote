import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UserTag } from "@/components/business/user-tag";
import { UserTagIcon } from "@/components/business/user-tag-icon";
import { translate } from "@/lib/i18n";
import {
    RECORDING_TAG_COLORS,
    RECORDING_TAG_ICONS,
    type RecordingTag,
    type RecordingTagIcon,
} from "@/lib/recording-tags";

const tag = (overrides: Partial<RecordingTag> = {}): RecordingTag => ({
    color: "blue",
    icon: "grid",
    id: "tag-1",
    name: "Review",
    ...overrides,
});

const renderIcon = (icon: RecordingTagIcon) =>
    renderToStaticMarkup(React.createElement(UserTagIcon, { icon }));

describe("recording tag visual semantics", () => {
    it("names every tag color in both languages", () => {
        const names = (language: "zh-CN" | "en") =>
            RECORDING_TAG_COLORS.map((color) =>
                translate(language, `recordingTagManager.colors.${color}`),
            );
        expect(new Set(names("zh-CN")).size).toBe(RECORDING_TAG_COLORS.length);
        expect(new Set(names("en")).size).toBe(RECORDING_TAG_COLORS.length);
        expect(translate("zh-CN", "recordingTagManager.colors.purple")).toBe(
            "紫",
        );
    });

    it("draws a different decorative icon for every tag icon", () => {
        const icons = RECORDING_TAG_ICONS.map(renderIcon);

        expect(new Set(icons).size).toBe(RECORDING_TAG_ICONS.length);
        for (const html of icons) {
            expect(html).toContain('aria-hidden="true"');
            expect(html).toContain('focusable="false"');
        }
    });

    it("falls back to the tag icon for an icon it does not know", () => {
        expect(renderIcon("unknown" as RecordingTagIcon)).toBe(
            renderIcon("tag"),
        );
    });

    it("keeps a long name readable and exposes the tag color", () => {
        const longName = "Weekly review follow-up";
        const html = renderToStaticMarkup(
            React.createElement(UserTag, {
                tag: tag({ color: "purple", icon: "star", name: longName }),
            }),
        );

        expect(html).toContain('data-tag-color="purple"');
        expect(html).toContain('data-tag-icon="star"');
        expect(html).toContain(longName);
    });
});
