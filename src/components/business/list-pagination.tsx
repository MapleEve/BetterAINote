import { Button } from "@/components/ui/button";
import styles from "./list-pagination.module.css";

export type ListPaginationProps = {
    currentPage: number;
    label: string;
    loaded: number;
    nextLabel: string;
    onNext: () => void;
    onPrevious: () => void;
    previousLabel: string;
    total: number;
    totalPages: number;
};

export function ListPagination({
    currentPage,
    label,
    loaded,
    nextLabel,
    onNext,
    onPrevious,
    previousLabel,
    total,
    totalPages,
}: ListPaginationProps) {
    const first = currentPage <= 1;
    const last = currentPage >= totalPages;
    return (
        <nav
            aria-label={label}
            className="m-2 p-3.5"
            data-panel="recording-list-pagination"
            data-state={
                first
                    ? "paginated-first"
                    : last
                      ? "paginated-last"
                      : "paginated"
            }
        >
            <div className={styles.divider}>
                <span className={styles.loaded}>
                    {loaded} / {total}
                </span>
            </div>
            <div className="flex items-center justify-center gap-2.5">
                <Button
                    data-control="recording-list-prev-page"
                    disabled={first}
                    onClick={onPrevious}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {previousLabel}
                </Button>
                <span className={styles.page}>
                    {currentPage} / {totalPages}
                </span>
                <Button
                    data-control="recording-list-next-page"
                    disabled={last}
                    onClick={onNext}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {nextLabel}
                </Button>
            </div>
        </nav>
    );
}
