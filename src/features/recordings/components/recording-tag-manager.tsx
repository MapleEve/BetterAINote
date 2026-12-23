"use client";

import {
    type MutableRefObject,
    type RefObject,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import { TagDeleteView } from "@/components/business/tag-delete-view";
import {
    TagEditView,
    type TagEditViewProps,
} from "@/components/business/tag-edit-view";
import {
    TagManageView,
    type TagManageViewProps,
} from "@/components/business/tag-manage-view";
import { TagManagerPopover } from "@/components/business/tag-manager-popover";
import { useLanguage } from "@/components/language-provider";
import { useHeldValue } from "@/components/ui/use-held-value";
import {
    adjustRecordingTagCounts,
    isDuplicateRecordingTagName,
    isValidRecordingTagName,
    MAX_RECORDING_TAG_NAME_LENGTH,
    normalizeRecordingTagName,
    RECORDING_TAG_COLORS,
    RECORDING_TAG_ICONS,
    type RecordingTag,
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

const DEFAULT_DRAFT: RecordingTagDraft = {
    color: "purple",
    icon: "grid",
    name: "",
};

type TagManagerLabels = TagManageViewProps["labels"] &
    TagEditViewProps["labels"];

function tagManagerLabels(
    t: ReturnType<typeof useLanguage>["t"],
    selectedCount: number,
): TagManagerLabels {
    const text = (key: string, values?: Record<string, string | number>) =>
        t(`recordingTagManager.${key}`, values);
    return {
        add: text("add"),
        addAria: text("addAria"),
        allTags: text("allTags"),
        cancel: text("cancel"),
        close: text("close"),
        color: text("color"),
        colors: Object.fromEntries(
            RECORDING_TAG_COLORS.map((color) => [
                color,
                text(`colors.${color}`),
            ]),
        ) as TagManagerLabels["colors"],
        deleteTag: text("deleteTag"),
        editCatalog: text("editCatalog"),
        editTag: (name) => text("editTag", { name }),
        emptyDescription: text("emptyDescription"),
        emptyTitle: text("emptyTitle"),
        finishEditing: text("finishEditing"),
        icon: text("icon"),
        icons: Object.fromEntries(
            RECORDING_TAG_ICONS.map((icon) => [icon, text(`icons.${icon}`)]),
        ) as TagManagerLabels["icons"],
        name: text("name"),
        namePlaceholder: text("namePlaceholder"),
        newTag: text("newTag"),
        noneSelected: text("noneSelected"),
        removeTag: (name) => text("removeTag", { name }),
        retry: text("retry"),
        save: text("save"),
        saving: text("saving"),
        selected: text("selected", { count: selectedCount }),
    };
}

type RecordingTagManagerPanelProps = RecordingTagManagerProps & {
    /** Lets the popover shell route Escape to the panel before dismissing. */
    escapeHandlerRef?: MutableRefObject<(() => boolean) | null>;
    /** Reports whether a save is in flight so the shell can hold outside dismissal. */
    busyRef?: MutableRefObject<boolean>;
    /** The name field of the open step. */
    nameInputRef?: RefObject<HTMLInputElement | null>;
    /** False while the popover fades out; a late save must not take the focus. */
    open?: boolean;
    titleId?: string;
};

/**
 * The recording a save belongs to, taken when the save starts. The user can
 * open another recording before the requests are done.
 */
type TagSession = { recordingId: string; tags: RecordingTag[] };

/** Manages the tags of one recording; mount it again for another one. */

export function RecordingTagManagerPanel({
    recording,
    availableTags,
    loadError,
    onAvailableTagsChange,
    onRecordingTagsChange,
    onClose,
    escapeHandlerRef,
    busyRef,
    nameInputRef,
    open = true,
    titleId,
}: RecordingTagManagerPanelProps) {
    const { t } = useLanguage();
    const [view, setView] = useState<ManagerView>({ type: "manage" });
    const [catalogEditing, setCatalogEditing] = useState(false);
    const [draft, setDraft] = useState<RecordingTagDraft>(DEFAULT_DRAFT);
    const [editDraft, setEditDraft] =
        useState<RecordingTagDraft>(DEFAULT_DRAFT);
    const [pending, setPending] = useState<PendingAction | null>(null);
    const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
    const [retryAction, setRetryAction] = useState<RetryAction | null>(null);
    const ownInputRef = useRef<HTMLInputElement>(null);
    const inputRef = nameInputRef ?? ownInputRef;
    const inFlightRef = useRef(false);
    const catalogRef = useRef(availableTags);
    const recordingTagsRef = useRef(recording.tags);
    catalogRef.current = availableTags;
    recordingTagsRef.current = recording.tags;
    const openRef = useRef(open);
    openRef.current = open;
    const mountedRef = useRef(false);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            // The next recording starts unlocked while this save finishes.
            if (busyRef) busyRef.current = false;
        };
    }, [busyRef]);
    const startSession = (): TagSession => ({
        recordingId: recording.id,
        tags: recordingTagsRef.current,
    });
    const focusNameField = (select = false) =>
        requestAnimationFrame(() => {
            if (!mountedRef.current || !openRef.current) return;
            inputRef.current?.focus();
            if (select) inputRef.current?.select();
        });

    const selectedTags = useMemo(
        () =>
            recording.tags.map(
                (tag) =>
                    availableTags.find((item) => item.id === tag.id) ?? tag,
            ),
        [availableTags, recording.tags],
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
        if (busyRef && mountedRef.current) busyRef.current = false;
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
        session: TagSession,
        tagIds: string[],
        touchedTagId: string | null,
    ) => {
        begin({ tagId: touchedTagId, type: "assignment" });
        clearError();
        try {
            const tags = await saveRecordingTagAssignments(
                session.recordingId,
                tagIds,
            );
            onRecordingTagsChange(session.recordingId, tags);
            emitCatalog(
                adjustRecordingTagCounts(
                    catalogRef.current,
                    session.tags.map((tag) => tag.id),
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
        const session = startSession();
        void saveAssignments(
            session,
            toggleRecordingTagId(
                session.tags.map((item) => item.id),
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
        const session = startSession();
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
            session,
            [...session.tags.map((tag) => tag.id), created.id],
            created.id,
        );
        focusNameField();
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
        const session = startSession();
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
                session.recordingId,
                session.tags.map((item) =>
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
        const session = startSession();
        begin({ tagId: tag.id, type: "delete" });
        clearError();
        try {
            await deleteRecordingTag(tag.id);
            emitCatalog(
                catalogRef.current.filter((item) => item.id !== tag.id),
            );
            onRecordingTagsChange(
                session.recordingId,
                session.tags.filter((item) => item.id !== tag.id),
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
            void saveAssignments(
                startSession(),
                retryAction.tagIds,
                retryAction.touchedTagId,
            );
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
        focusNameField(true);
    };

    const showManage = () => {
        setView({ type: "manage" });
        focusNameField();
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

    const clearDuplicateError = () => {
        if (errorKey === "duplicateName") clearError();
    };
    const common = {
        error: visibleError
            ? {
                  message: visibleError,
                  onRetry: retryAction ? retry : undefined,
              }
            : null,
        labels: tagManagerLabels(t, selectedTags.length),
        onClose: close,
        state,
        title,
        titleId,
    };

    const nameField = {
        maxNameLength: MAX_RECORDING_TAG_NAME_LENGTH,
        nameInputRef: inputRef,
    };

    if (view.type === "manage") {
        return (
            <TagManageView
                {...common}
                {...nameField}
                available={availableTags}
                draft={draft}
                editingCatalog={catalogEditing}
                onDraftChange={(change) => {
                    setDraft((current) => ({ ...current, ...change }));
                    if (change.name !== undefined) clearDuplicateError();
                }}
                onEditTag={openEdit}
                onSubmit={() => void submitCreate(draft)}
                onToggleEditing={() => setCatalogEditing((value) => !value)}
                onToggleTag={toggleTag}
                pending={
                    pending && {
                        submitting: pending.type !== "assignment",
                        tagId: "tagId" in pending ? pending.tagId : null,
                    }
                }
                selected={selectedTags}
                submittable={canCreate}
            />
        );
    }
    if (view.type === "edit") {
        return (
            <TagEditView
                {...common}
                {...nameField}
                draft={editDraft}
                onCancel={backToManage}
                onDelete={() => {
                    clearError();
                    setView({ tag: view.tag, type: "delete" });
                }}
                onDraftChange={(change) => {
                    setEditDraft((current) => ({ ...current, ...change }));
                    if (change.name !== undefined) clearDuplicateError();
                }}
                onSubmit={() => void submitUpdate(view.tag, editDraft)}
                saving={busy}
                submittable={canSaveEdit}
            />
        );
    }
    const affected =
        availableTags.find((item) => item.id === view.tag.id)?.recordingCount ??
        view.tag.recordingCount ??
        0;
    return (
        <TagDeleteView
            {...common}
            deleting={busy}
            description={t("recordingTagManager.deleteDescription", {
                count: affected,
            })}
            name={view.tag.name}
            onCancel={() => openEdit(view.tag)}
            onSubmit={() => void confirmDelete(view.tag)}
        />
    );
}

export function RecordingTagManager({
    open = true,
    ...props
}: RecordingTagManagerProps & { open?: boolean }) {
    const titleId = useId();
    // While the popover fades out it keeps the recording it was opened for,
    // even if another one is already open behind it.
    const shown = useHeldValue(open, props);
    const escapeHandlerRef = useRef<(() => boolean) | null>(null);
    const busyRef = useRef(false);
    const nameInputRef = useRef<HTMLInputElement | null>(null);
    const openerRef = useRef<HTMLElement | null>(null);
    const wasOpenRef = useRef(false);
    if (open && !wasOpenRef.current && typeof document !== "undefined") {
        openerRef.current =
            document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
    }
    wasOpenRef.current = open;

    const close = (restoreFocus: boolean) => {
        const opener = openerRef.current;
        props.onClose?.();
        if (!restoreFocus) return;
        requestAnimationFrame(() => {
            if (opener?.isConnected) opener.focus();
        });
    };

    return (
        <TagManagerPopover
            isInsideOpener={(target) =>
                target.closest('[data-control="recording-tag-manager"]') !==
                null
            }
            isLocked={() => busyRef.current}
            labelledBy={titleId}
            nameInputRef={nameInputRef}
            onClose={close}
            onEscape={() => escapeHandlerRef.current?.() ?? false}
            open={open}
        >
            <RecordingTagManagerPanel
                {...shown}
                busyRef={busyRef}
                escapeHandlerRef={escapeHandlerRef}
                key={shown.recording.id}
                nameInputRef={nameInputRef}
                onClose={() => close(true)}
                open={open}
                titleId={titleId}
            />
        </TagManagerPopover>
    );
}
