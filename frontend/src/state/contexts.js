import { createContext, useContext } from "react";

export const FinancialContext = createContext(null);
export const WorkspaceContext = createContext(null);

function useRequired(context, name) {
  const value = useContext(context);
  if (!value) throw new Error(`${name} requires AppProviders`);
  return value;
}

/** @returns {{financialEpoch:number,deletionPending:boolean,invalidateFinancialData:Function}} Financial reset contract. */
export function useFinancialData() {
  return useRequired(FinancialContext, "useFinancialData");
}

/** @returns {{workspaceId:?string,workspace:?object,documents:Array,status:string,error:?,refreshWorkspaces:Function,refreshWorkspace:Function,workspaces:Array,page:?object,listStatus:string,listError:?,offset:number,setOffset:Function,selectWorkspace:Function}} Owned workspace contract. */
export function useWorkspace() {
  return useRequired(WorkspaceContext, "useWorkspace");
}
