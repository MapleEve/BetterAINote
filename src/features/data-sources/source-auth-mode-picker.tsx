import { useLanguage } from "@/components/language-provider";
import { ChoiceCard, ChoiceCardGroup } from "@/components/ui/choice-card";
import type { SourceAuthMode } from "@/lib/data-sources/catalog";
import { getSourceAuthModeDisplayLabel } from "@/lib/data-sources/presentation";

const OPEN_PLATFORM_AUTH_MODE = "oauth-device-flow" satisfies SourceAuthMode;

/** Chooses between the sign-in methods of one source. */
export function SourceAuthModePicker({
    authMode,
    authModes,
    disabled,
    onChange,
}: {
    authMode: string;
    authModes: readonly string[];
    disabled: boolean;
    onChange: (mode: string) => void;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        <ChoiceCardGroup
            aria-label={isZh ? "选择登录方式" : "Select auth mode"}
            className="mb-[18px]"
            disabled={disabled}
            onValueChange={(mode) => {
                if (mode) onChange(mode);
            }}
            value={authMode}
        >
            {authModes.map((mode) => {
                const isOpenPlatform = mode === OPEN_PLATFORM_AUTH_MODE;
                const badge = isOpenPlatform
                    ? { en: "Recommended", zh: "推荐" }
                    : { en: "Personal", zh: "个人" };
                const description = isOpenPlatform
                    ? {
                          en: "Uses your workspace app's authorization and can import recordings.",
                          zh: "使用企业应用的授权信息，可以导入录音。",
                      }
                    : {
                          en: "Uses your own web sign-in. It can be verified but cannot import recordings yet.",
                          zh: "使用个人网页登录信息，目前只能验证连接，不能导入录音。",
                      };
                return (
                    <ChoiceCard
                        badge={isZh ? badge.zh : badge.en}
                        badgeTone={isOpenPlatform ? "accent" : "neutral"}
                        description={isZh ? description.zh : description.en}
                        key={mode}
                        title={getSourceAuthModeDisplayLabel(mode, language)}
                        value={mode}
                    />
                );
            })}
        </ChoiceCardGroup>
    );
}
