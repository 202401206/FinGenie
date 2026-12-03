import { createContext, useContext } from "react";

export const FinancialContext = createContext(null);
export const WorkspaceContext = createContext(null);
import { PreferencesContext } from "../hooks/usePreferences.js";
export { PreferencesContext };

function useRequired(context, name) {
  const value = useContext(context);
  if (!value) throw new Error(`${name} requires AppProviders`);
  return value;
}

/** Financial reset and deletion lifecycle shared by routed features.
 * @returns {{financialEpoch:number,deletionPending:boolean,invalidateFinancialData:Function,deletionOperation:?object,deletionError:?object,deletionBusy:boolean,deletionMessage:string,beginDeletion:Function,resumeDeletion:Function,stopWaiting:Function}}
 */
export function useFinancialData() {
  return useRequired(FinancialContext, "useFinancialData");
}

/** @returns {{workspaceId:?string,workspace:?object,documents:Array,status:string,error:?,refreshWorkspaces:Function,refreshWorkspace:Function,workspaces:Array,page:?object,listStatus:string,listError:?,offset:number,setOffset:Function,selectWorkspace:Function}} Owned workspace contract. */
export function useWorkspace() {
  return useRequired(WorkspaceContext, "useWorkspace");
}

/** Server-confirmed preferences, outside the financial reset subtree. */
export function usePreferences() {
  return useRequired(PreferencesContext, "usePreferences");
}
