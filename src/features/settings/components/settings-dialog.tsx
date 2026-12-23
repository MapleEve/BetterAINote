"use client";

import { Cpu, Database, FileText, Monitor, X } from "lucide-react";
import * as React from "react";
import { SettingsFrame } from "@/components/business/settings-frame";
import {
    SettingsRail,
    SettingsRailGroup,
    SettingsRailItem,
} from "@/components/business/settings-rail";
import { SlidersGlyph, SparklePlusGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { isFocusLost } from "@/lib/focus";
import {
    addBrowserWindowEventListener,
    readBrowserHash,
    readBrowserStorage,
    removeBrowserWindowEventListener,
    writeBrowserHash,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import type { CanonicalSettingsSection } from "@/types/settings";
import {
    type SettingsBusyContextValue,
    SettingsBusyProvider,
} from "./settings-busy-context";
import { SettingsContent } from "./settings-content";

interface SettingsDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    trigger?: React.ReactElement;
}

interface SettingsNavItem {
    labelKey: string;
    id: CanonicalSettingsSection;
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
}

interface SettingsNavGroup {
    labelKey: string;
    items: SettingsNavItem[];
}

const settingsNav: SettingsNavItem[] = [
    {
        labelKey: "settingsDialog.sections.transcription",
        id: "transcription",
        icon: FileText,
    },
    {
        labelKey: "settingsDialog.sections.titleGeneration",
        id: "title-generation",
        icon: SparklePlusGlyph,
    },
    {
        labelKey: "settingsDialog.sections.voscript",
        id: "voscript",
        icon: Cpu,
    },
    {
        labelKey: "settingsDialog.sections.dataSources",
        id: "data-sources",
        icon: Database,
    },
    {
        labelKey: "settingsDialog.sections.appearance",
        id: "appearance",
        icon: Monitor,
    },
    {
        labelKey: "settingsDialog.sections.misc",
        id: "misc",
        icon: SlidersGlyph,
    },
];

function getSettingsNavItem(id: CanonicalSettingsSection): SettingsNavItem {
    const item = settingsNav.find((entry) => entry.id === id);
    if (!item) {
        throw new Error(`Unknown settings section: ${id}`);
    }

    return item;
}

const settingsNavGroups: SettingsNavGroup[] = [
    {
        labelKey: "settingsDialog.groups.transcriptionServices",
        items: [
            getSettingsNavItem("transcription"),
            getSettingsNavItem("title-generation"),
            getSettingsNavItem("voscript"),
        ],
    },
    {
        labelKey: "settingsDialog.groups.dataConnections",
        items: [getSettingsNavItem("data-sources")],
    },
    {
        labelKey: "settingsDialog.groups.appInterface",
        items: [getSettingsNavItem("appearance"), getSettingsNavItem("misc")],
    },
];

const orderedSettingsNav = settingsNavGroups.flatMap((group) => group.items);

const STORAGE_KEY = "settings-last-section";
const COMPACT_SETTINGS_MEDIA_QUERY = "(max-width: 899px)";
const SETTINGS_SECTION_SELECT_ID = "settings-section-select";

export function normalizeSettingsSection(
    value: string | null | undefined,
): CanonicalSettingsSection | null {
    if (!value) {
        return null;
    }

    return orderedSettingsNav.some((item) => item.id === value)
        ? (value as CanonicalSettingsSection)
        : null;
}

function getSettingsSectionIndex(section: CanonicalSettingsSection): number {
    return Math.max(
        orderedSettingsNav.findIndex((item) => item.id === section),
        0,
    );
}

function normalizeRovingIndex(index: number): number {
    const count = orderedSettingsNav.length;
    return ((index % count) + count) % count;
}

function focusVisibleSettingsNavigation(
    navButtons: Array<HTMLButtonElement | null>,
    section: CanonicalSettingsSection,
) {
    if (
        typeof window !== "undefined" &&
        window.matchMedia(COMPACT_SETTINGS_MEDIA_QUERY).matches
    ) {
        document.getElementById(SETTINGS_SECTION_SELECT_ID)?.focus({
            preventScroll: true,
        });
        return;
    }

    navButtons[getSettingsSectionIndex(section)]?.focus({
        preventScroll: true,
    });
}

function resolveInitialSettingsSection(): CanonicalSettingsSection {
    const hashSection = normalizeSettingsSection(readBrowserHash());
    if (hashSection) {
        return hashSection;
    }

    const storageSection = normalizeSettingsSection(
        readBrowserStorage(STORAGE_KEY),
    );
    return storageSection ?? orderedSettingsNav[0].id;
}

export function SettingsDialog(props: SettingsDialogProps) {
    const { t } = useLanguage();
    const [activeSection, setActiveSection] =
        React.useState<CanonicalSettingsSection>(orderedSettingsNav[0].id);
    const [rovingIndex, setRovingIndex] = React.useState(0);
    const [hasResolvedInitialSection, setHasResolvedInitialSection] =
        React.useState(false);
    const [busySections, setBusySections] = React.useState<
        Record<string, true>
    >({});
    const navButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
    const scrollBodyRef = React.useRef<HTMLDivElement | null>(null);
    const shouldFocusNavOnOpenRef = React.useRef(false);
    const busyFocusRef = React.useRef<HTMLElement | null>(null);
    const contentFocusRef = React.useRef<HTMLElement | null>(null);

    const isSettingsBusy = Object.keys(busySections).length > 0;

    const setSettingsSectionBusy = React.useCallback(
        (section: string, busy: boolean) => {
            setBusySections((current) => {
                const isCurrentlyBusy = Boolean(current[section]);
                if (isCurrentlyBusy === busy) {
                    return current;
                }

                if (busy) {
                    return {
                        ...current,
                        [section]: true,
                    };
                }

                const { [section]: _removed, ...rest } = current;
                return rest;
            });
        },
        [],
    );

    const applyActiveSettingsSection = React.useCallback(
        (section: CanonicalSettingsSection) => {
            setActiveSection(section);
            setRovingIndex(getSettingsSectionIndex(section));
        },
        [],
    );

    const focusSettingsNavIndex = React.useCallback((index: number) => {
        const nextIndex = normalizeRovingIndex(index);
        setRovingIndex(nextIndex);
        navButtonRefs.current[nextIndex]?.focus({ preventScroll: true });
    }, []);

    const busyContextValue = React.useMemo<SettingsBusyContextValue>(
        () => ({
            isSettingsBusy,
            setSettingsSectionBusy,
        }),
        [isSettingsBusy, setSettingsSectionBusy],
    );

    const handleDialogOpenChange = React.useCallback(
        (open: boolean) => {
            if (!open && isSettingsBusy) {
                return;
            }

            props.onOpenChange(open);
        },
        [isSettingsBusy, props.onOpenChange],
    );

    const handleOpenAutoFocus = React.useCallback(
        (event: Event) => {
            event.preventDefault();
            const initialSection = resolveInitialSettingsSection();
            shouldFocusNavOnOpenRef.current = true;
            applyActiveSettingsSection(initialSection);
            setHasResolvedInitialSection(true);
            focusVisibleSettingsNavigation(
                navButtonRefs.current,
                initialSection,
            );
        },
        [applyActiveSettingsSection],
    );

    const handleNavKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>, itemIndex: number) => {
            let nextIndex: number | null = null;

            switch (event.key) {
                case "ArrowDown":
                case "ArrowRight":
                    nextIndex = itemIndex + 1;
                    break;
                case "ArrowUp":
                case "ArrowLeft":
                    nextIndex = itemIndex - 1;
                    break;
                case "Home":
                    nextIndex = 0;
                    break;
                case "End":
                    nextIndex = orderedSettingsNav.length - 1;
                    break;
                default:
                    return;
            }

            event.preventDefault();
            focusSettingsNavIndex(nextIndex);
        },
        [focusSettingsNavIndex],
    );

    React.useEffect(() => {
        if (!props.open) {
            setHasResolvedInitialSection(false);
            setBusySections({});
            return;
        }

        const initialSection = resolveInitialSettingsSection();
        shouldFocusNavOnOpenRef.current = true;
        applyActiveSettingsSection(initialSection);
        setHasResolvedInitialSection(true);
    }, [applyActiveSettingsSection, props.open]);

    React.useEffect(() => {
        if (!props.open) return;

        const handleHashChange = () => {
            const validSection = normalizeSettingsSection(readBrowserHash());
            if (!validSection) return;
            applyActiveSettingsSection(validSection);
        };

        addBrowserWindowEventListener("hashchange", handleHashChange);

        return () => {
            removeBrowserWindowEventListener("hashchange", handleHashChange);
        };
    }, [applyActiveSettingsSection, props.open]);

    React.useEffect(() => {
        if (!props.open || !hasResolvedInitialSection) return;

        writeBrowserHash(activeSection);
        writeBrowserStorage(STORAGE_KEY, activeSection);
    }, [activeSection, hasResolvedInitialSection, props.open]);

    React.useLayoutEffect(() => {
        if (
            !props.open ||
            !hasResolvedInitialSection ||
            !shouldFocusNavOnOpenRef.current
        ) {
            return;
        }

        if (isSettingsBusy) {
            return;
        }

        // What was saved, or the user, may already have placed the focus.
        if (
            !isFocusLost() &&
            scrollBodyRef.current?.contains(document.activeElement)
        ) {
            busyFocusRef.current = null;
            shouldFocusNavOnOpenRef.current = false;
            return;
        }

        // A save disables the control that started it, which drops its focus.
        const interrupted = busyFocusRef.current;
        busyFocusRef.current = null;
        if (interrupted?.isConnected) {
            interrupted.focus({ preventScroll: true });
            if (document.activeElement === interrupted) {
                shouldFocusNavOnOpenRef.current = false;
                return;
            }
        }

        const target =
            typeof window !== "undefined" &&
            window.matchMedia(COMPACT_SETTINGS_MEDIA_QUERY).matches
                ? document.getElementById(SETTINGS_SECTION_SELECT_ID)
                : navButtonRefs.current[getSettingsSectionIndex(activeSection)];
        if (!target) return;
        target.focus({ preventScroll: true });
        if (document.activeElement === target) {
            shouldFocusNavOnOpenRef.current = false;
        }
    }, [activeSection, hasResolvedInitialSection, isSettingsBusy, props.open]);

    React.useLayoutEffect(() => {
        if (props.open && isSettingsBusy) {
            busyFocusRef.current = contentFocusRef.current;
            shouldFocusNavOnOpenRef.current = true;
        }
    }, [isSettingsBusy, props.open]);

    const resetSettingsScroll = React.useCallback(
        (section: CanonicalSettingsSection) => {
            if (section !== activeSection) return;

            const scrollBody = scrollBodyRef.current;
            if (!scrollBody) return;
            scrollBody.scrollTo({ top: 0, left: 0 });
        },
        [activeSection],
    );

    React.useLayoutEffect(() => {
        if (!props.open || !hasResolvedInitialSection) return;

        resetSettingsScroll(activeSection);
    }, [
        activeSection,
        hasResolvedInitialSection,
        props.open,
        resetSettingsScroll,
    ]);

    const renderNavItem = (item: SettingsNavItem) => {
        const itemIndex = getSettingsSectionIndex(item.id);
        return (
            <SettingsRailItem
                key={item.id}
                ref={(node) => {
                    navButtonRefs.current[itemIndex] = node;
                }}
                disabled={isSettingsBusy}
                icon={<item.icon aria-hidden="true" />}
                label={t(item.labelKey)}
                onClick={() => {
                    if (!isSettingsBusy) applyActiveSettingsSection(item.id);
                }}
                onFocus={() => setRovingIndex(itemIndex)}
                onKeyDown={(event) => handleNavKeyDown(event, itemIndex)}
                selected={activeSection === item.id}
                tabIndex={rovingIndex === itemIndex ? 0 : -1}
            />
        );
    };

    return (
        <Dialog open={props.open} onOpenChange={handleDialogOpenChange}>
            {props.trigger ? (
                <DialogTrigger asChild>{props.trigger}</DialogTrigger>
            ) : null}
            <DialogContent
                aria-label={t("settingsDialog.title")}
                aria-busy={isSettingsBusy}
                size="lg"
                onFocusCapture={(event) => {
                    const target = event.target as HTMLElement;
                    if (scrollBodyRef.current?.contains(target)) {
                        contentFocusRef.current = target;
                    } else if (event.currentTarget.contains(target)) {
                        contentFocusRef.current = null;
                    }
                    // Focus in a portaled menu still belongs to its trigger.
                }}
                onPointerDownCapture={(event) => {
                    // Menus opened by pointer never focus their trigger.
                    const control = (
                        event.target as HTMLElement
                    ).closest<HTMLElement>("button, input");
                    if (control && scrollBodyRef.current?.contains(control)) {
                        contentFocusRef.current = control;
                    }
                }}
                onOpenAutoFocus={handleOpenAutoFocus}
                onEscapeKeyDown={(event) => {
                    if (isSettingsBusy) {
                        event.preventDefault();
                    }
                }}
                onInteractOutside={(event) => {
                    if (isSettingsBusy) {
                        event.preventDefault();
                    }
                }}
            >
                <DialogTitle className="sr-only">
                    {t("settingsDialog.title")}
                </DialogTitle>
                <DialogDescription className="sr-only">
                    {t("settingsDialog.singleUserSelfHosted")}
                </DialogDescription>
                <SettingsBusyProvider value={busyContextValue}>
                    <SettingsFrame
                        actions={
                            <DialogClose asChild>
                                <IconButton
                                    aria-label={t("settingsDialog.close")}
                                    disabled={isSettingsBusy}
                                    size="dialog"
                                >
                                    <X aria-hidden="true" />
                                </IconButton>
                            </DialogClose>
                        }
                        badge={<Monitor />}
                        compactNavigation={
                            <Select
                                id={SETTINGS_SECTION_SELECT_ID}
                                aria-label={t("settingsDialog.title")}
                                disabled={isSettingsBusy}
                                options={orderedSettingsNav.map((item) => ({
                                    label: t(item.labelKey),
                                    value: item.id,
                                }))}
                                value={activeSection}
                                onValueChange={(value) => {
                                    const section =
                                        normalizeSettingsSection(value);
                                    if (section && !isSettingsBusy) {
                                        applyActiveSettingsSection(section);
                                    }
                                }}
                            />
                        }
                        navigation={
                            <SettingsRail
                                aria-label={t("settingsDialog.title")}
                            >
                                {settingsNavGroups.map((group) => (
                                    <SettingsRailGroup
                                        key={group.labelKey}
                                        label={t(group.labelKey)}
                                    >
                                        {group.items.map(renderNavItem)}
                                    </SettingsRailGroup>
                                ))}
                            </SettingsRail>
                        }
                        subtitle={t("settingsDialog.singleUserSelfHosted")}
                        title={t("settingsDialog.localDeployment")}
                    >
                        <SettingsContent
                            activeSection={activeSection}
                            scrollRef={scrollBodyRef}
                        />
                    </SettingsFrame>
                </SettingsBusyProvider>
            </DialogContent>
        </Dialog>
    );
}
