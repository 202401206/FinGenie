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
  signInWithGoogle,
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
  signInWithGoogle,
  signUpWithPassword as signUpUser,
  resendConfirmationEmail,
  signOutClient as signOutUser,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
};
