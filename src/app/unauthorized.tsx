import { EmptyState } from "@/components/ui/empty-state";

export default function UnauthorizedPage() {
    return (
        <main className="flex min-h-screen items-center justify-center p-6">
            <EmptyState
                description="请通过本地桌面客户端打开，或在测试环境中建立会话后再访问。"
                title="需要本地工作区会话"
                variant="panel"
            />
        </main>
    );
}
