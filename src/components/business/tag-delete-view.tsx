import { CircleAlert } from "lucide-react";

import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { PopoverFooter } from "@/components/ui/popover-footer";
import { TagManagerFrame, type TagManagerViewProps } from "./tag-manager-frame";

export type TagDeleteViewProps = TagManagerViewProps<{
    cancel: string;
    deleteTag: string;
}> & {
    deleting?: boolean;
    /** What happens to the recordings that carry the tag. */
    description: string;
    name: string;
    onCancel: () => void;
    onSubmit: () => void;
};

/** Asks before a tag is removed from every recording. */
export function TagDeleteView({
    deleting = false,
    description,
    labels,
    name,
    onCancel,
    onSubmit,
    ...frame
}: TagDeleteViewProps) {
    return (
        <TagManagerFrame
            {...frame}
            busy={deleting}
            footer={
                <PopoverFooter>
                    <Button
                        disabled={deleting}
                        onClick={onCancel}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {labels.cancel}
                    </Button>
                    <Button
                        data-control="recording-tag-delete"
                        disabled={deleting}
                        onClick={onSubmit}
                        size="sm"
                        status={deleting ? "loading" : "idle"}
                        type="button"
                        variant="danger"
                    >
                        {labels.deleteTag}
                    </Button>
                </PopoverFooter>
            }
            labels={labels}
            notice={
                <Banner
                    icon={<CircleAlert />}
                    title={
                        <>
                            <strong>{name}</strong> {description}
                        </>
                    }
                    tone="err"
                    variant="confirm"
                />
            }
            view="delete"
        >
            {null}
        </TagManagerFrame>
    );
}
