import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PopoverHeader } from "@/components/ui/popover-header";
import { ActivityItem, type ActivityItemProps } from "./activity-item";
import styles from "./activity-panel.module.css";

export type ActivityPanelProps = {
    /** The line under the title, for example how many notices are open. */
    count: string;
    empty: { description?: string; title: string };
    items: (ActivityItemProps & { id: string })[];
    labels: { close: string; list: string };
    onClose: () => void;
    onSync: () => void;
    status: {
        action: string;
        actionState?: string;
        busy: boolean;
        line: string;
        sub: string;
        tone: "error" | "ok" | "paused" | "syncing";
    };
    title: string;
};

export function ActivityPanel({
    count,
    empty,
    items,
    labels,
    onClose,
    onSync,
    status,
    title,
}: ActivityPanelProps) {
    return (
        <div className={styles.panel}>
            <PopoverHeader
                closeLabel={labels.close}
                onClose={onClose}
                subtitle={count}
                title={title}
            />
            <output
                className={styles.status}
                data-part="dashboard-activity-status"
                data-state={status.tone}
            >
                <span aria-hidden="true" className={styles.dot} />
                <div className={styles.statusText}>
                    <span className={styles.line}>{status.line}</span>
                    <span className={styles.sub}>{status.sub}</span>
                </div>
                <Button
                    aria-busy={status.busy}
                    data-control="dashboard-activity-sync"
                    data-state={status.actionState}
                    disabled={status.busy}
                    onClick={onSync}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {status.action}
                </Button>
            </output>
            {items.length > 0 ? (
                <ul aria-label={labels.list} className={styles.list}>
                    {items.map(({ id, ...item }) => (
                        <ActivityItem key={id} {...item} />
                    ))}
                </ul>
            ) : (
                <EmptyState
                    description={empty.description}
                    icon={<Check />}
                    title={empty.title}
                    tone="success"
                    variant="popover"
                />
            )}
        </div>
    );
}
