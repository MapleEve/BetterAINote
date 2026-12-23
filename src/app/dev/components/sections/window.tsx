import { Breadcrumbs, Topbar } from "@/components/business/topbar";
import {
    TitlebarAvatarButton,
    TitlebarSearchButton,
    WindowTitlebar,
} from "@/components/business/window-titlebar";
import { BellGlyph, RefreshGlyph } from "@/components/icons/glyphs";
import { IconButton } from "@/components/ui/icon-button";
import { Demo, Section } from "../demo";

export function WindowSections() {
    return (
        <Section
            columns="full"
            description="macOS 统一标题栏与面包屑"
            id="window"
            title="WindowTitlebar / Topbar"
        >
            <Demo stage="canvas" state="default" title="WindowTitlebar">
                <WindowTitlebar>
                    <TitlebarSearchButton shortcut="⌘K">
                        搜索录音、说话人、标签
                    </TitlebarSearchButton>
                    <IconButton aria-label="同步" size="titlebar">
                        <RefreshGlyph />
                    </IconButton>
                    <IconButton aria-label="通知" badge="2" size="titlebar">
                        <BellGlyph />
                    </IconButton>
                    <TitlebarAvatarButton aria-label="账户" name="M" />
                </WindowTitlebar>
            </Demo>
            <Demo stage="canvas" state="default" title="Topbar">
                <Topbar>
                    <Breadcrumbs
                        current="产品周会 · Q2 priorities review"
                        label="当前位置"
                        trail={["全部录音", "钉钉"]}
                    />
                </Topbar>
            </Demo>
        </Section>
    );
}
