import { useAuth } from "../hooks/useAuth.js";
import { isLiveSupabase } from "../services/supabase.js";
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
