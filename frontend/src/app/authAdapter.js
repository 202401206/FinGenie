import { useAuth } from "../hooks/useAuth.js";
import * as ownerAuth from "../features/auth/index.js";
import { isLiveSupabase } from "../services/supabase.js";
export const authContract = ownerAuth;
export function useAppAuth() {
  const auth = useAuth();
  const status =
    auth.status ??
    (auth.loading
      ? "initializing"
      : auth.session?.access_token && auth.user?.id
        ? "authenticated"
        : !isLiveSupabase
          ? "unavailable"
          : "unauthenticated");
  return { ...auth, status };
}
