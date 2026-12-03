import { createContext, useContext } from "react";
export const WorkspaceExperienceContext = createContext(null);
export function useWorkspaceExperience() {
  const value = useContext(WorkspaceExperienceContext);
  if (!value) throw new Error("Workspace experience requires AppProviders");
  return value;
}
