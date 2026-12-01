import { useAuth as useLegacyAuth } from "../hooks/useAuth.js";
import { isLiveSupabase } from "../services/supabase.js";
const modules = import.meta.glob("../features/auth/index.{js,jsx}", {
  eager: true,
});
export const authContract = Object.values(modules)[0];
const useCurrentAuth = authContract?.useAuth ?? useLegacyAuth;
/** Adapt the owner provider without creating sessions or SDK operations. */
export function useAppAuth() {
  const auth = useCurrentAuth();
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
