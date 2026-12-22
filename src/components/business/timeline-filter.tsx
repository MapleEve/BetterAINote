import {
    FilterChip,
    FilterChipGroup,
    type FilterChipGroupProps,
} from "@/components/ui/filter-chip";

export type TimelineFilterOption<T extends string> = {
    count: number;
    disabled?: boolean;
    label: string;
    value: T;
};

export function TimelineFilter<T extends string>({
    options,
    value,
    ...props
}: Omit<FilterChipGroupProps<T>, "children"> & {
    options: readonly TimelineFilterOption<T>[];
}) {
    return (
        <FilterChipGroup
            data-list-filter-row="timeline"
            data-panel="dashboard-recording-time-filter"
            value={value}
            {...props}
        >
            {options.map((option) => (
                <FilterChip
                    count={option.count}
                    data-control="dashboard-recording-time-filter"
                    data-filter={option.value}
                    data-state={option.value === value ? "selected" : "idle"}
                    disabled={option.disabled}
                    key={option.value}
                    value={option.value}
                >
                    {option.label}
                </FilterChip>
            ))}
        </FilterChipGroup>
    );
}
