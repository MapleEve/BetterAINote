"use client";

import { Check, CircleAlert, Pencil, Plus, Trash2, X } from "lucide-react";
import {
    type MutableRefObject,
    type ReactNode,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
    adjustRecordingTagCounts,
    isDuplicateRecordingTagName,
    isRecordingTagColor,
    isRecordingTagIcon,
    isValidRecordingTagName,
    MAX_RECORDING_TAG_NAME_LENGTH,
    normalizeRecordingTagName,
    RECORDING_TAG_COLORS,
    RECORDING_TAG_ICONS,
    type RecordingTag,
    type RecordingTagColor,
    type RecordingTagIcon,
    toggleRecordingTagId,
} from "@/lib/recording-tags";
import {
    createRecordingTag,
    deleteRecordingTag,
    type RecordingTagDraft,
    RecordingTagRequestError,
    saveRecordingTagAssignments,
    updateRecordingTag,
} from "@/services/recording-tags";
import type { Recording } from "@/types/recording";
import { RecordingTagIconGlyph } from "./recording-tag-visuals";

interface RecordingTagManagerProps {
    recording: Recording;
    availableTags: RecordingTag[];
    onAvailableTagsChange: (tags: RecordingTag[]) => void;
    onRecordingTagsChange: (recordingId: string, tags: RecordingTag[]) => void;
    loadError?: string | null;
    onClose?: () => void;
}

type ManagerView =
    | { type: "manage" }
    | { tag: RecordingTag; type: "edit" }
    | { tag: RecordingTag; type: "delete" };

type PendingAction =
    | { tagId: string | null; type: "assignment" }
    | { type: "create" }
    | { tagId: string; type: "update" }
    | { tagId: string; type: "delete" };

type RetryAction =
    | { tagIds: string[]; touchedTagId: string | null; type: "assignment" }
    | { draft: RecordingTagDraft; type: "create" }
    | { draft: RecordingTagDraft; tag: RecordingTag; type: "update" }
    | { tag: RecordingTag; type: "delete" };

type ErrorKey =
    | "assignmentFailed"
    | "createFailed"
    | "deleteFailed"
    | "duplicateName"
    | "updateFailed";

export type RecordingTagManagerState =
    | "delete-confirm"
    | "edit"
    | "empty"
    | "error"
    | "ready"
    | "saving";

export function resolveRecordingTagManagerState({
    catalogSize,
    hasError,
    pending,
    view,
}: {
    catalogSize: number;
    hasError: boolean;
    pending: boolean;
    view: ManagerView["type"];
}): RecordingTagManagerState {
    if (pending) return "saving";
    if (hasError) return "error";
    if (view === "delete") return "delete-confirm";
    if (view === "edit") return "edit";
    return catalogSize === 0 ? "empty" : "ready";
}

export function recordingTagErrorKey(
    error: unknown,
    fallback: ErrorKey,
): ErrorKey {
    return error instanceof RecordingTagRequestError &&
        error.status === 409 &&
        (fallback === "createFailed" || fallback === "updateFailed")
        ? "duplicateName"
        : fallback;
}

function SectionLabel({ children, id }: { children: ReactNode; id?: string }) {
    return (
        <div
            className="flex min-h-[10.5px] items-center justify-between gap-2 font-mono text-[10.5px] leading-none font-semibold tracking-[0.08em] text-muted-foreground uppercase"
            id={id}
        >
            {children}
        </div>
    );
}

function PanelFooter({ children }: { children: ReactNode }) {
    return (
        <footer className="flex shrink-0 items-center gap-1.5 border-t border-[var(--card-popover-divider)] bg-[var(--card-popover-footer-bg)] px-3.5 py-2.5">
            {children}
        </footer>
    );
}

const DEFAULT_DRAFT: RecordingTagDraft = {
    color: "purple",
    icon: "grid",
    name: "",
};

function TagColorPicker({
    disabled,
    labelId,
    onChange,
    roomy,
    value,
}: {
    disabled: boolean;
    labelId: string;
    onChange: (color: RecordingTagColor) => void;
    roomy?: boolean;
    value: RecordingTagColor;
}) {
    const { t } = useLanguage();
    return (
        <ToggleGroup
            aria-labelledby={labelId}
            className="flex-wrap"
            disabled={disabled}
            onValueChange={(next) => {
                if (isRecordingTagColor(next)) onChange(next);
            }}
            spacing={roomy ? 2 : 1}
            type="single"
            value={value}
        >
            {RECORDING_TAG_COLORS.map((color) => (
                <ToggleGroupItem
                    aria-label={t(`recordingTagManager.colors.${color}`)}
                    className="size-[18px] rounded-full border-2 border-transparent bg-[var(--tag-c)] p-0 transition-transform hover:scale-110 hover:bg-[var(--tag-c)] data-[state=on]:border-foreground data-[state=on]:bg-[var(--tag-c)] data-[state=on]:shadow-[inset_0_0_0_2px_var(--card-popover-bg)] data-[tag-color=blue]:[--tag-c:var(--tag-blue)] data-[tag-color=green]:[--tag-c:var(--tag-green)] data-[tag-color=orange]:[--tag-c:var(--tag-amber)] data-[tag-color=purple]:[--tag-c:var(--tag-violet)] data-[tag-color=red]:[--tag-c:var(--tag-rose)] data-[tag-color=slate]:[--tag-c:var(--tag-slate)]"
                    data-tag-color={color}
                    key={color}
                    value={color}
                />
            ))}
        </ToggleGroup>
    );
}

function TagIconPicker({
    disabled,
    grid,
    labelId,
    onChange,
    value,
}: {
    disabled: boolean;
    grid?: boolean;
    labelId: string;
    onChange: (icon: RecordingTagIcon) => void;
    value: RecordingTagIcon;
}) {
    const { t } = useLanguage();
    return (
        <ToggleGroup
            aria-labelledby={labelId}
            className={grid ? undefined : "flex-wrap"}
            disabled={disabled}
            layout={grid ? "iconGrid" : "default"}
            onValueChange={(next) => {
                if (isRecordingTagIcon(next)) onChange(next);
            }}
            spacing={grid ? 1.5 : 1}
            type="single"
            value={value}
        >
            {RECORDING_TAG_ICONS.map((icon) => (
                <ToggleGroupItem
                    aria-label={t(`recordingTagManager.icons.${icon}`)}
                    className="size-[22px] rounded-[5px] border border-border bg-muted p-0 text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)] data-[grid=true]:size-7 data-[grid=true]:bg-[var(--bg-elevated)] data-[state=on]:border-primary/50 data-[state=on]:bg-[var(--accent-soft)] data-[state=on]:text-primary [&>svg]:size-[11px] data-[grid=true]:[&>svg]:size-3.5"
                    data-grid={grid ? "true" : undefined}
                    key={icon}
                    value={icon}
                >
                    <RecordingTagIconGlyph icon={icon} />
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

type RecordingTagManagerPanelProps = RecordingTagManagerProps & {
    /** Lets the popover shell route Escape to the panel before dismissing. */
    escapeHandlerRef?: MutableRefObject<(() => boolean) | null>;
    /** Reports whether a save is in flight so the shell can hold outside dismissal. */
    busyRef?: MutableRefObject<boolean>;
    titleId?: string;
};

export function RecordingTagManagerPanel({
    recording,
    availableTags,
    loadError,
    onAvailableTagsChange,
    onRecordingTagsChange,
    onClose,
    escapeHandlerRef,
    busyRef,
    titleId,
}: RecordingTagManagerPanelProps) {
    const { t } = useLanguage();
    const idPrefix = useId();
    const [view, setView] = useState<ManagerView>({ type: "manage" });
    const [catalogEditing, setCatalogEditing] = useState(false);
    const [draft, setDraft] = useState<RecordingTagDraft>(DEFAULT_DRAFT);
    const [editDraft, setEditDraft] =
        useState<RecordingTagDraft>(DEFAULT_DRAFT);
    const [pending, setPending] = useState<PendingAction | null>(null);
    const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
    const [retryAction, setRetryAction] = useState<RetryAction | null>(null);
    const createInputRef = useRef<HTMLInputElement>(null);
    const editInputRef = useRef<HTMLInputElement>(null);
    const inFlightRef = useRef(false);
    const catalogRef = useRef(availableTags);
    const recordingTagsRef = useRef(recording.tags);
    catalogRef.current = availableTags;
    recordingTagsRef.current = recording.tags;

    const selectedTagIds = useMemo(
        () => recording.tags.map((tag) => tag.id),
        [recording.tags],
    );
    const busy = pending !== null;
    const visibleError = errorKey
        ? t(`recordingTagManager.${errorKey}`)
        : (loadError ?? null);
    const state = resolveRecordingTagManagerState({
        catalogSize: availableTags.length,
        hasError: Boolean(visibleError),
        pending: busy,
        view: view.type,
    });
    const createName = normalizeRecordingTagName(draft.name);
    const canCreate = isValidRecordingTagName(createName) && !busy;
    const editName = normalizeRecordingTagName(editDraft.name);
    const canSaveEdit = isValidRecordingTagName(editName) && !busy;

    const close = () => onClose?.();

    const begin = (action: PendingAction) => {
        inFlightRef.current = true;
        if (busyRef) busyRef.current = true;
        setPending(action);
    };

    const finish = () => {
        inFlightRef.current = false;
        if (busyRef) busyRef.current = false;
        setPending(null);
    };

    const clearError = () => {
        setErrorKey(null);
        setRetryAction(null);
    };

    const fail = (key: ErrorKey, retry: RetryAction | null) => {
        setErrorKey(key);
        setRetryAction(retry);
    };

    const emitCatalog = (next: RecordingTag[]) => {
        catalogRef.current = next;
        onAvailableTagsChange(next);
    };

    const saveAssignments = async (
        tagIds: string[],
        touchedTagId: string | null,
    ) => {
        begin({ tagId: touchedTagId, type: "assignment" });
        clearError();
        const previousIds = recordingTagsRef.current.map((tag) => tag.id);
        try {
            const tags = await saveRecordingTagAssignments(
                recording.id,
                tagIds,
            );
            recordingTagsRef.current = tags;
            onRecordingTagsChange(recording.id, tags);
            emitCatalog(
                adjustRecordingTagCounts(
                    catalogRef.current,
                    previousIds,
                    tags.map((tag) => tag.id),
                ),
            );
        } catch (error) {
            fail(recordingTagErrorKey(error, "assignmentFailed"), {
                tagIds,
                touchedTagId,
                type: "assignment",
            });
        } finally {
            finish();
        }
    };

    const toggleTag = (tag: RecordingTag) => {
        if (inFlightRef.current) return;
        void saveAssignments(
            toggleRecordingTagId(
                recordingTagsRef.current.map((item) => item.id),
                tag.id,
            ),
            tag.id,
        );
    };

    const submitCreate = async (input: RecordingTagDraft) => {
        const name = normalizeRecordingTagName(input.name);
        if (inFlightRef.current || !isValidRecordingTagName(name)) return;
        if (isDuplicateRecordingTagName(catalogRef.current, name)) {
            fail("duplicateName", null);
            return;
        }

        const payload = { ...input, name };
        begin({ type: "create" });
        clearError();
        let created: RecordingTag;
        try {
            created = await createRecordingTag(payload);
        } catch (error) {
            finish();
            fail(recordingTagErrorKey(error, "createFailed"), {
                draft: payload,
                type: "create",
            });
            return;
        }

        emitCatalog([
            { ...created, recordingCount: created.recordingCount ?? 0 },
            ...catalogRef.current.filter((tag) => tag.id !== created.id),
        ]);
        setDraft((current) => ({ ...current, name: "" }));
        await saveAssignments(
            [...recordingTagsRef.current.map((tag) => tag.id), created.id],
            created.id,
        );
        requestAnimationFrame(() => createInputRef.current?.focus());
    };

    const submitUpdate = async (
        tag: RecordingTag,
        input: RecordingTagDraft,
    ) => {
        const name = normalizeRecordingTagName(input.name);
        if (inFlightRef.current || !isValidRecordingTagName(name)) return;
        if (isDuplicateRecordingTagName(catalogRef.current, name, tag.id)) {
            fail("duplicateName", null);
            return;
        }

        const payload = { ...input, name };
        begin({ tagId: tag.id, type: "update" });
        clearError();
        try {
            const updated = await updateRecordingTag(tag.id, payload);
            emitCatalog(
                catalogRef.current.map((item) =>
                    item.id === updated.id
                        ? {
                              ...updated,
                              recordingCount:
                                  updated.recordingCount ?? item.recordingCount,
                          }
                        : item,
                ),
            );
            const { recordingCount: _count, ...visual } = updated;
            onRecordingTagsChange(
                recording.id,
                recordingTagsRef.current.map((item) =>
                    item.id === updated.id ? visual : item,
                ),
            );
            showManage();
        } catch (error) {
            fail(recordingTagErrorKey(error, "updateFailed"), {
                draft: payload,
                tag,
                type: "update",
            });
        } finally {
            finish();
        }
    };

    const confirmDelete = async (tag: RecordingTag) => {
        if (inFlightRef.current) return;
        begin({ tagId: tag.id, type: "delete" });
        clearError();
        try {
            await deleteRecordingTag(tag.id);
            emitCatalog(
                catalogRef.current.filter((item) => item.id !== tag.id),
            );
            onRecordingTagsChange(
                recording.id,
                recordingTagsRef.current.filter((item) => item.id !== tag.id),
            );
            showManage();
        } catch (error) {
            fail(recordingTagErrorKey(error, "deleteFailed"), {
                tag,
                type: "delete",
            });
        } finally {
            finish();
        }
    };

    const retry = () => {
        if (!retryAction || inFlightRef.current) return;
        if (retryAction.type === "assignment") {
            void saveAssignments(retryAction.tagIds, retryAction.touchedTagId);
        } else if (retryAction.type === "create") {
            void submitCreate(retryAction.draft);
        } else if (retryAction.type === "update") {
            void submitUpdate(retryAction.tag, retryAction.draft);
        } else {
            void confirmDelete(retryAction.tag);
        }
    };

    const openEdit = (tag: RecordingTag) => {
        clearError();
        setEditDraft({ color: tag.color, icon: tag.icon, name: tag.name });
        setView({ tag, type: "edit" });
        requestAnimationFrame(() => {
            editInputRef.current?.focus();
            editInputRef.current?.select();
        });
    };

    const showManage = () => {
        setView({ type: "manage" });
        requestAnimationFrame(() => createInputRef.current?.focus());
    };

    const backToManage = () => {
        if (inFlightRef.current) return;
        clearError();
        showManage();
    };

    const title =
        view.type === "edit"
            ? t("recordingTagManager.editTitle")
            : view.type === "delete"
              ? t("recordingTagManager.deleteTitle", { name: view.tag.name })
              : t("recordingTagManager.title");

    const errorAlert = visibleError ? (
        <Alert
            density="compact"
            layout="inline"
            role="alert"
            variant="statusError"
        >
            <CircleAlert aria-hidden="true" className="size-3.5!" />
            <AlertDescription className="min-w-0 flex-1" density="compact">
                <span className="min-w-0 flex-1">{visibleError}</span>
                {retryAction ? (
                    <Button
                        className="h-6 px-2 text-xs"
                        disabled={busy}
                        onClick={retry}
                        size="xs"
                        type="button"
                        variant="ghost"
                    >
                        {t("recordingTagManager.retry")}
                    </Button>
                ) : null}
            </AlertDescription>
        </Alert>
    ) : null;

    const renderManage = () => {
        const selectedTags = recording.tags.map(
            (tag) => availableTags.find((item) => item.id === tag.id) ?? tag,
        );
        return (
            <>
                {errorAlert}
                {availableTags.length === 0 ? (
                    <div
                        className="px-2.5 pt-3.5 pb-1 text-center"
                        data-part="recording-tag-manager-empty"
                    >
                        <div className="m-0 mb-1 text-[13px] leading-[1.35] font-semibold text-foreground">
                            {t("recordingTagManager.emptyTitle")}
                        </div>
                        <div className="m-0 text-xs leading-normal font-medium text-muted-foreground">
                            {t("recordingTagManager.emptyDescription")}
                        </div>
                    </div>
                ) : (
                    <>
                        <section
                            aria-labelledby={`${idPrefix}-selected`}
                            className="flex flex-col gap-2"
                        >
                            <SectionLabel id={`${idPrefix}-selected`}>
                                {t("recordingTagManager.selected", {
                                    count: selectedTags.length,
                                })}
                            </SectionLabel>
                            <div className="flex min-h-[22px] flex-wrap gap-1">
                                {selectedTags.length === 0 ? (
                                    <div className="m-0 text-xs leading-[22px] text-muted-foreground">
                                        {t("recordingTagManager.noneSelected")}
                                    </div>
                                ) : (
                                    selectedTags.map((tag) => (
                                        <span
                                            className="inline-flex h-[22px] max-w-full items-center gap-[5px] rounded-full border border-border bg-muted pr-1 pl-2 text-[11px] font-semibold text-foreground [&>svg]:size-[11px] [&>svg]:shrink-0"
                                            data-part="recording-tag-selected-chip"
                                            data-tag-id={tag.id}
                                            key={tag.id}
                                        >
                                            <RecordingTagIconGlyph
                                                icon={tag.icon}
                                            />
                                            <span className="truncate">
                                                {tag.name}
                                            </span>
                                            <Button
                                                aria-label={t(
                                                    "recordingTagManager.removeTag",
                                                    { name: tag.name },
                                                )}
                                                className="size-4 rounded-full text-muted-foreground hover:bg-[var(--bg-elevated)] [&_svg]:size-[9px]"
                                                disabled={busy}
                                                onClick={() => toggleTag(tag)}
                                                size="icon-xs"
                                                type="button"
                                                variant="ghost"
                                            >
                                                <X />
                                            </Button>
                                        </span>
                                    ))
                                )}
                            </div>
                        </section>
                        <section
                            aria-labelledby={`${idPrefix}-all`}
                            className="flex flex-col gap-2"
                        >
                            <SectionLabel>
                                <span id={`${idPrefix}-all`}>
                                    {t("recordingTagManager.allTags")}
                                </span>
                                <Button
                                    className="h-5 px-1.5 font-sans text-[11px] tracking-normal normal-case"
                                    data-control="recording-tag-catalog-edit"
                                    disabled={busy}
                                    onClick={() =>
                                        setCatalogEditing((value) => !value)
                                    }
                                    size="xs"
                                    type="button"
                                    variant="ghost"
                                >
                                    {catalogEditing
                                        ? t("recordingTagManager.finishEditing")
                                        : t("recordingTagManager.editCatalog")}
                                </Button>
                            </SectionLabel>
                            <div className="flex flex-wrap gap-1">
                                {availableTags.map((tag) => {
                                    const selected = selectedTagIds.includes(
                                        tag.id,
                                    );
                                    const tagBusy =
                                        pending?.type === "assignment" &&
                                        pending.tagId === tag.id;
                                    return (
                                        <Button
                                            aria-busy={tagBusy || undefined}
                                            aria-label={
                                                catalogEditing
                                                    ? t(
                                                          "recordingTagManager.editTag",
                                                          { name: tag.name },
                                                      )
                                                    : undefined
                                            }
                                            aria-pressed={
                                                catalogEditing
                                                    ? undefined
                                                    : selected
                                            }
                                            className="h-6 max-w-full gap-[5px] rounded-full border-border bg-muted px-2.5 text-[11.5px] font-semibold text-[var(--fg-secondary)] shadow-none hover:bg-[var(--bg-elevated)] hover:text-foreground has-[>svg]:px-2.5 aria-pressed:border-primary/35 aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-primary data-[tag-color=blue]:[--tag-c:var(--tag-blue)] data-[tag-color=green]:[--tag-c:var(--tag-green)] data-[tag-color=orange]:[--tag-c:var(--tag-amber)] data-[tag-color=purple]:[--tag-c:var(--tag-violet)] data-[tag-color=red]:[--tag-c:var(--tag-rose)] data-[tag-color=slate]:[--tag-c:var(--tag-slate)] [&>svg]:size-[11px]"
                                            data-control="recording-tag-toggle"
                                            data-tag-color={tag.color}
                                            data-tag-id={tag.id}
                                            disabled={busy}
                                            key={tag.id}
                                            onClick={() =>
                                                catalogEditing
                                                    ? openEdit(tag)
                                                    : toggleTag(tag)
                                            }
                                            size="xs"
                                            type="button"
                                            variant="outline"
                                        >
                                            {tagBusy ? (
                                                <Spinner
                                                    aria-hidden="true"
                                                    size="2xs"
                                                />
                                            ) : (
                                                <RecordingTagIconGlyph
                                                    className="text-[var(--tag-c)]"
                                                    icon={tag.icon}
                                                />
                                            )}
                                            <span className="truncate">
                                                {tag.name}
                                            </span>
                                            {catalogEditing ? (
                                                <Pencil aria-hidden="true" />
                                            ) : selected ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="ml-0.5 inline-grid size-3.5 place-items-center rounded-full bg-primary/70 text-primary-foreground [&>svg]:size-[9px]"
                                                >
                                                    <Check strokeWidth={3} />
                                                </span>
                                            ) : null}
                                        </Button>
                                    );
                                })}
                            </div>
                        </section>
                    </>
                )}
                <fieldset
                    aria-labelledby={`${idPrefix}-create`}
                    className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
                >
                    {availableTags.length > 0 ? (
                        <SectionLabel id={`${idPrefix}-create`}>
                            {t("recordingTagManager.newTag")}
                        </SectionLabel>
                    ) : (
                        <span className="sr-only" id={`${idPrefix}-create`}>
                            {t("recordingTagManager.newTag")}
                        </span>
                    )}
                    <div className="flex items-center gap-1.5">
                        <Input
                            aria-label={t("recordingTagManager.name")}
                            className="h-7 min-w-0 flex-1 rounded-md border-border bg-muted px-2.5 py-0 text-xs font-medium shadow-none md:text-xs"
                            disabled={busy}
                            maxLength={MAX_RECORDING_TAG_NAME_LENGTH}
                            onChange={(event) => {
                                const name = event.target.value;
                                setDraft((current) => ({ ...current, name }));
                                if (errorKey === "duplicateName") clearError();
                            }}
                            onKeyDown={(event) => {
                                if (event.key !== "Enter") return;
                                event.preventDefault();
                                void submitCreate(draft);
                            }}
                            data-control="recording-tag-create-name"
                            placeholder={t(
                                "recordingTagManager.namePlaceholder",
                            )}
                            ref={createInputRef}
                            value={draft.name}
                        />
                        <Button
                            aria-busy={pending?.type === "create" || undefined}
                            aria-label={t("recordingTagManager.addAria")}
                            className="h-7 gap-1 border border-primary/35 px-2.5 text-[11.5px] font-semibold text-primary hover:bg-primary/15 hover:text-primary has-[>svg]:px-2.5 [&_svg]:size-[11px]"
                            data-control="recording-tag-create"
                            disabled={!canCreate}
                            onClick={() => void submitCreate(draft)}
                            size="xs"
                            type="button"
                            variant="ghost"
                        >
                            {pending?.type === "create" ? (
                                <Spinner aria-hidden="true" size="2xs" />
                            ) : (
                                <Plus aria-hidden="true" />
                            )}
                            {t("recordingTagManager.add")}
                        </Button>
                    </div>
                    <div className="flex items-center gap-2.5">
                        <span
                            className="w-7 shrink-0 font-mono text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                            id={`${idPrefix}-create-color`}
                        >
                            {t("recordingTagManager.color")}
                        </span>
                        <TagColorPicker
                            disabled={busy}
                            labelId={`${idPrefix}-create-color`}
                            onChange={(color) =>
                                setDraft((current) => ({ ...current, color }))
                            }
                            value={draft.color}
                        />
                    </div>
                    <div className="flex items-start gap-2.5">
                        <span
                            className="w-7 shrink-0 pt-1 font-mono text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                            id={`${idPrefix}-create-icon`}
                        >
                            {t("recordingTagManager.icon")}
                        </span>
                        <TagIconPicker
                            disabled={busy}
                            labelId={`${idPrefix}-create-icon`}
                            onChange={(icon) =>
                                setDraft((current) => ({ ...current, icon }))
                            }
                            value={draft.icon}
                        />
                    </div>
                </fieldset>
            </>
        );
    };

    const renderEdit = (tag: RecordingTag) => (
        <div className="flex flex-col gap-3">
            {errorAlert}
            <div className="flex flex-col gap-1.5">
                <Label
                    className="text-xs text-muted-foreground"
                    htmlFor={`${idPrefix}-edit-name`}
                >
                    {t("recordingTagManager.name")}
                </Label>
                <Input
                    className="h-8 rounded-md border-border bg-muted px-2.5 py-0 text-[13px] font-medium shadow-none md:text-[13px]"
                    disabled={busy}
                    id={`${idPrefix}-edit-name`}
                    maxLength={MAX_RECORDING_TAG_NAME_LENGTH}
                    onChange={(event) => {
                        const name = event.target.value;
                        setEditDraft((current) => ({ ...current, name }));
                        if (errorKey === "duplicateName") clearError();
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        void submitUpdate(tag, editDraft);
                    }}
                    ref={editInputRef}
                    value={editDraft.name}
                />
            </div>
            <div className="flex flex-col gap-2.5 rounded-md border border-border bg-muted px-3 py-2.5">
                <span
                    className="font-mono text-[11px] leading-none font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    id={`${idPrefix}-edit-color`}
                >
                    {t("recordingTagManager.color")}
                </span>
                <TagColorPicker
                    disabled={busy}
                    labelId={`${idPrefix}-edit-color`}
                    onChange={(color) =>
                        setEditDraft((current) => ({ ...current, color }))
                    }
                    roomy
                    value={editDraft.color}
                />
            </div>
            <div className="flex flex-col gap-2.5 rounded-md border border-border bg-muted px-3 py-2.5">
                <span
                    className="font-mono text-[11px] leading-none font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    id={`${idPrefix}-edit-icon`}
                >
                    {t("recordingTagManager.icon")}
                </span>
                <TagIconPicker
                    disabled={busy}
                    grid
                    labelId={`${idPrefix}-edit-icon`}
                    onChange={(icon) =>
                        setEditDraft((current) => ({ ...current, icon }))
                    }
                    value={editDraft.icon}
                />
            </div>
        </div>
    );

    const renderDelete = (tag: RecordingTag) => {
        const count =
            availableTags.find((item) => item.id === tag.id)?.recordingCount ??
            tag.recordingCount ??
            0;
        return (
            <>
                <Alert
                    density="comfortable"
                    layout="inline"
                    variant="destructiveSoftNeutral"
                >
                    <CircleAlert
                        aria-hidden="true"
                        className="size-3.5! shrink-0 text-destructive"
                    />
                    <AlertDescription
                        className="flex-1 text-[12.5px] text-foreground!"
                        density="comfortable"
                    >
                        <strong>{tag.name}</strong>{" "}
                        {t("recordingTagManager.deleteDescription", { count })}
                    </AlertDescription>
                </Alert>
                {errorAlert}
            </>
        );
    };

    if (escapeHandlerRef) {
        escapeHandlerRef.current = () => {
            // Keep the panel mounted while a save is in flight so its result stays visible.
            if (inFlightRef.current) return true;
            if (view.type === "manage") return false;
            if (view.type === "delete") openEdit(view.tag);
            else backToManage();
            return true;
        };
    }

    return (
        <div
            aria-busy={busy || undefined}
            className="flex min-h-0 flex-1 flex-col"
            data-panel="recording-tag-manager"
            data-state={state}
            data-view={view.type}
        >
            <header className="flex h-[43px] shrink-0 items-center justify-between gap-2 border-b border-[var(--card-popover-divider)] px-3">
                <div
                    className="m-0 truncate text-[12.5px] leading-none font-semibold text-foreground"
                    id={titleId}
                >
                    {title}
                </div>
                <Button
                    aria-label={t("recordingTagManager.close")}
                    className="size-[22px] text-muted-foreground [&_svg]:size-[11px]"
                    disabled={busy}
                    onClick={close}
                    size="icon-xs"
                    type="button"
                    variant="ghost"
                >
                    <X />
                </Button>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 pt-3 pb-3.5">
                {view.type === "edit"
                    ? renderEdit(view.tag)
                    : view.type === "delete"
                      ? renderDelete(view.tag)
                      : renderManage()}
            </div>
            {view.type === "edit" ? (
                <PanelFooter>
                    <Button
                        className="h-7 text-[11.5px] [&_svg]:size-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={busy}
                        onClick={() => {
                            clearError();
                            setView({ tag: view.tag, type: "delete" });
                        }}
                        size="xs"
                        type="button"
                        variant="ghost"
                    >
                        <Trash2 aria-hidden="true" />
                        {t("recordingTagManager.deleteTag")}
                    </Button>
                    <span className="flex-1" />
                    <Button
                        className="h-7 text-[11.5px] [&_svg]:size-3"
                        disabled={busy}
                        onClick={backToManage}
                        size="xs"
                        type="button"
                        variant="ghost"
                    >
                        {t("recordingTagManager.cancel")}
                    </Button>
                    <Button
                        aria-busy={pending?.type === "update" || undefined}
                        className="h-7 text-[11.5px] [&_svg]:size-3"
                        disabled={!canSaveEdit}
                        data-control="recording-tag-save"
                        onClick={() => void submitUpdate(view.tag, editDraft)}
                        size="xs"
                        type="button"
                    >
                        {pending?.type === "update" ? (
                            <Spinner aria-hidden="true" size="2xs" />
                        ) : (
                            <Check aria-hidden="true" />
                        )}
                        {t("recordingTagManager.save")}
                    </Button>
                </PanelFooter>
            ) : view.type === "delete" ? (
                <PanelFooter>
                    <span className="flex-1" />
                    <Button
                        className="h-7 text-[11.5px] [&_svg]:size-3"
                        disabled={busy}
                        onClick={() => openEdit(view.tag)}
                        size="xs"
                        type="button"
                        variant="ghost"
                    >
                        {t("recordingTagManager.cancel")}
                    </Button>
                    <Button
                        aria-busy={pending?.type === "delete" || undefined}
                        className="h-7 text-[11.5px] [&_svg]:size-3"
                        disabled={busy}
                        onClick={() => void confirmDelete(view.tag)}
                        size="xs"
                        type="button"
                        variant="destructive"
                    >
                        {pending?.type === "delete" ? (
                            <Spinner aria-hidden="true" size="2xs" />
                        ) : (
                            <Trash2 aria-hidden="true" />
                        )}
                        {t("recordingTagManager.deleteTag")}
                    </Button>
                </PanelFooter>
            ) : null}
            <span aria-live="polite" className="sr-only">
                {busy ? t("recordingTagManager.saving") : ""}
            </span>
        </div>
    );
}

export function RecordingTagManager(props: RecordingTagManagerProps) {
    const titleId = useId();
    const escapeHandlerRef = useRef<(() => boolean) | null>(null);
    const busyRef = useRef(false);
    const openerRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        if (document.activeElement instanceof HTMLElement) {
            openerRef.current = document.activeElement;
        }
    }, []);

    const close = () => {
        const opener = openerRef.current;
        props.onClose?.();
        requestAnimationFrame(() => {
            if (opener?.isConnected) opener.focus();
        });
    };

    return (
        <Popover
            modal={false}
            onOpenChange={(open) => {
                if (!open) close();
            }}
            open
        >
            <PopoverAnchor asChild>
                <span
                    aria-hidden="true"
                    className="block size-0"
                    data-part="recording-tag-manager-anchor"
                />
            </PopoverAnchor>
            <PopoverContent
                align="start"
                aria-labelledby={titleId}
                className="z-[var(--z-modal)] flex max-h-[min(460px,var(--radix-popover-content-available-height))] w-[min(320px,calc(100vw-24px))] flex-col gap-0 overflow-hidden rounded-xl border-[var(--card-popover-border)] bg-[var(--card-popover-bg)] p-0 text-foreground [box-shadow:var(--card-popover-shadow)]"
                collisionPadding={12}
                data-control="recording-tag-manager-popover"
                onEscapeKeyDown={(event) => {
                    if (escapeHandlerRef.current?.()) event.preventDefault();
                }}
                onInteractOutside={(event) => {
                    const target = event.target;
                    if (
                        busyRef.current ||
                        (target instanceof Element &&
                            target.closest(
                                '[data-control="recording-tag-manager"]',
                            ))
                    ) {
                        event.preventDefault();
                    }
                }}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    const content = event.currentTarget;
                    requestAnimationFrame(() => {
                        if (content instanceof HTMLElement) {
                            content
                                .querySelector<HTMLInputElement>(
                                    '[data-control="recording-tag-create-name"]',
                                )
                                ?.focus();
                        }
                    });
                }}
                side="bottom"
                sideOffset={8}
            >
                <RecordingTagManagerPanel
                    {...props}
                    busyRef={busyRef}
                    escapeHandlerRef={escapeHandlerRef}
                    onClose={close}
                    titleId={titleId}
                />
            </PopoverContent>
        </Popover>
    );
}
