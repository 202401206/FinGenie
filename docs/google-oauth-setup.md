# Google sign-in

Google sign-in is available on the Login and Signup pages. Both use the existing
Supabase project, PKCE callback and backend identity verification. No new backend
endpoint, database migration or frontend Google secret is required.

## Configure Google Cloud

1. Open Google Auth Platform in your Google Cloud project.
2. Configure Branding, Audience and the basic OpenID/email/profile scopes.
3. Create an OAuth client with application type **Web application**.
4. Add this Authorized JavaScript origin:

       https://fingenie-web.onrender.com

5. Copy the callback URL displayed by Supabase's Google provider settings into
   Google's **Authorized redirect URIs**. It has this form:

       https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback

   This Google redirect URI is the Supabase callback, not the frontend callback.

6. Keep the client secret private. If the Google application is in Testing,
   explicitly add the people who will test it to its test-user audience.

## Configure the existing Supabase project

1. In Authentication, open the Google provider settings.
2. Enable Google and enter the Google OAuth client ID and client secret there.
3. Under Authentication > URL Configuration, set Site URL to:

       https://fingenie-web.onrender.com

4. Add the exact frontend Redirect URL:

       https://fingenie-web.onrender.com/auth/callback

   Preserve the existing password-reset and necessary development redirects.
   Local Google tests also need the exact local frontend callback URL.

5. Do not disable PKCE or backend identity verification to work around a setup
   error. Do not put the Google client secret in any VITE_ variable.

The frontend still needs only the existing VITE_SUPABASE_URL,
VITE_SUPABASE_PUBLISHABLE_KEY and VITE_API_BASE_URL configuration. Ensure Render's
static site rewrites all application routes to /index.html, then deploy the
reviewed frontend commit.

## Application behavior

- Continue with Google works without entering the email/password form.
- The browser leaves only after the OAuth URL has been prepared and the request
  is still current. A pending redirect is cancelled on logout, a newer auth
  action, or leaving the sign-in page.
- The SDK owns the PKCE code exchange. The callback does not exchange it again.
- A validated return path is kept in per-tab session storage for up to 15 minutes
  and consumed once after callback success. This record contains no tokens.
- Provider cancellation and setup errors are shown to the user. Missing provider
  configuration is not reported as a successful sign-in.
- The existing AuthProvider checks the Supabase session against GET /api/me
  before protected financial content is displayed.
- Password sign-in, signup, reset and logout retain their existing behavior.

## Verify before release

Run the frontend tests, lint and build. Automated tests use the real Supabase SDK
for PKCE URL construction, mocked provider responses and real application
components. They do not certify a live Google sign-in.

After configuring Google and Supabase, manually verify on the deployed frontend:

1. Start from Login and then from Signup with a disposable Google test account.
2. Return to /auth/callback and confirm the signed-in account reaches Documents.
3. Open a protected workspace while signed out, sign in and check the return path.
4. Cancel at Google and confirm that no private page is shown.
5. Sign out, then choose a different Google account and verify data isolation.
6. Check email/password sign-in and password reset still work.

Never save account passwords, authorization codes or tokens in reports or Git.

Official references:

- [Supabase Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
- [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
- [Supabase JavaScript OAuth](https://supabase.com/docs/reference/javascript/auth-signinwithoauth)
