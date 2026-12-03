import { useCallback, useEffect, useState } from "react";
import { matchPath, useLocation, useNavigate } from "react-router-dom";
import { useAppAuth } from "../app/authAdapter.js";
import { WorkspaceContext, useFinancialData } from "./contexts.js";
import { useOwnedRead } from "./useOwnedRead.js";
import {
  listWorkspaces,
  readWorkspace,
} from "../features/documents/documentService.js";

/** URL workspace IDs override selection and are verified by an authenticated read. */
export function WorkspaceProvider({ children }) {
  const auth = useAppAuth();
  const user = auth?.user ?? null;
  const isAuthenticated =
    auth?.status != null
      ? auth.status === "authenticated"
      : Boolean(user?.id && auth?.session?.access_token && !auth?.loading);
  const { financialEpoch, deletionPending } = useFinancialData();
  const location = useLocation();
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);

  const route =
    matchPath("/workspaces/:workspaceId/:view", location.pathname) ??
    matchPath("/documents/:workspaceId", location.pathname);
  const workspaceId = route?.params.workspaceId ?? selected;
  const scope = `${user?.id}:${financialEpoch}`;
  const allowed = Boolean(user?.id) && isAuthenticated && !deletionPending;

  const loadList = useCallback(
    (signal) => listWorkspaces(offset, signal),
    [offset],
  );
  const loadDetail = useCallback(
    (signal) => readWorkspace(workspaceId, signal),
    [workspaceId],
  );

  const list = useOwnedRead(`${scope}:${offset}`, loadList, allowed);
  const detail = useOwnedRead(
    `${scope}:${workspaceId}`,
    loadDetail,
    allowed && Boolean(workspaceId),
  );

  useEffect(() => {
    if (detail.data?.workspace?.id) setSelected(detail.data.workspace.id);
  }, [detail.data]);
  const selectWorkspace = (id, item) => {
    if (id === workspaceId && route?.params.view) return;
    const currentView = route?.params.view;
    const view =
      ["chat", "summary", "transactions"].includes(currentView) &&
      !(
        currentView === "transactions" &&
        item?.document_type === "balance_sheet"
      )
        ? currentView
        : "dashboard";
    navigate(`/workspaces/${encodeURIComponent(id)}/${view}`);
  };

  return (
    <WorkspaceContext.Provider
      value={{
        workspaceId,
        workspace: detail.data?.workspace ?? null,
        documents: detail.data?.documents ?? [],
        status: detail.status,
        error: detail.error,
        refreshWorkspace: detail.refresh,
        refreshWorkspaces: list.refresh,
        workspaces: list.data?.items ?? [],
        page: list.data,
        listStatus: list.status,
        listError: list.error,
        offset,
        setOffset,
        selectWorkspace,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
