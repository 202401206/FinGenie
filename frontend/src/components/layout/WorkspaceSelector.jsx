import { useWorkspace, useFinancialData } from "../../state/index.js";

/** Selection preserves chat/dashboard context; options represent only the loaded page. */
export function WorkspaceSelector() {
  const { workspaceId, workspace, workspaces, selectWorkspace } =
    useWorkspace();
  const { deletionPending } = useFinancialData();

  return (
    <label className="fg-workspace-selector">
      <span>Workspace (loaded page)</span>
      <select
        aria-label="Workspace"
        value={workspaceId ?? ""}
        disabled={deletionPending}
        onChange={(event) => selectWorkspace(event.target.value)}
      >
        <option value="" disabled>
          Select workspace
        </option>
        {workspaceId && !workspaces.some((item) => item.id === workspaceId) && (
          <option value={workspaceId}>
            {workspace?.name ?? "Current workspace"}
          </option>
        )}
        {workspaces.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}
