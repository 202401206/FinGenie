/**
 * FinGenie Authentication Service Interface
 * Re-exports the unified Supabase client and provides authentication actions
 * backed by Person 2's auth client service.
 */
import {
  supabase,
  isLiveSupabase,
  getAccessToken,
  getAuthSession,
} from "./supabase.js";
import {
  signInWithPassword,
  signUpWithPassword,
  resendConfirmationEmail,
  signOutClient,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
} from "../features/auth/services/authClient.js";

export {
  supabase,
  isLiveSupabase,
  getAccessToken,
  getAuthSession,
  signInWithPassword as signIn,
  signUpWithPassword as signUpUser,
  resendConfirmationEmail,
  signOutClient as signOutUser,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
};

export async function signInWithGoogle(returnTo) {
  if (!supabase) {
    throw new Error("Google OAuth requires a configured Supabase environment.");
  }
  const callback = new URL("/auth/callback", window.location.origin);
  if (returnTo) callback.searchParams.set("returnTo", returnTo);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.href },
  });
  if (error) throw error;
  return data;
}
