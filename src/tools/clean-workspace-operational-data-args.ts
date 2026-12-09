export function parseWorkspaceCleanupSlug(args: string[]): string {
    const slugArg = args.find((arg) => arg.startsWith("--workspace-slug="));
    const confirmArg = args.find((arg) => arg.startsWith("--confirm="));
    const slug = slugArg?.slice("--workspace-slug=".length).trim();
    const confirmation = confirmArg?.slice("--confirm=".length).trim();

    if (!slug || confirmation !== `CLEAN-${slug}-OPERATIONAL-DATA`) {
        throw new Error(
            "Uso: node dist/tools/clean-workspace-operational-data.js " +
                "--workspace-slug=palencia --confirm=CLEAN-palencia-OPERATIONAL-DATA"
        );
    }
    return slug;
}
