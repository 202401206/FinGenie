import { useToast } from "../../hooks/useToast.js";
import { useEffect, useRef, useState } from "react";
import { useAppAuth } from "../../app/authAdapter.js";
import { Notice } from "../../components/ui/Notice.jsx";
/** Account operations belong to Shlok Patel. This component owns form markup only. */
function AccountControlsForm() {
  const auth = useAppAuth();
  const notify = useToast();
  const [name, setName] = useState(auth.user?.user_metadata?.full_name ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(null);
  const current = useRef(auth.user?.id);
  current.current = auth.user?.id;
  const lock = useRef(false);
  useEffect(() => {
    current.current = auth.user?.id;
    return () => {
      current.current = null;
    };
  }, [auth.user?.id]);
  useEffect(() => {
    setName(auth.user?.user_metadata?.full_name ?? "");
  }, [auth.user?.user_metadata?.full_name]);
  const run = async (method, values) => {
    if (method === "updateProfile" && !values.fullName) {
      setError(new Error("Enter your full name."));
      return;
    }
    if (lock.current || typeof auth[method] !== "function") return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setMessage("");
    const id = auth.user?.id;
    try {
      const result = await auth[method](values);
      if (current.current !== id) return;
      if (result?.error) throw result.error;
      if (method === "updateEmail") {
        setMessage(
          result?.confirmationRequired === false &&
            result?.user?.email === email
            ? "Email updated."
            : "Email change requested. Check your inbox for confirmation; your current email remains in use until confirmed.",
        );
        setEmail("");
      } else if (method === "updatePassword") {
        setPassword("");
        setMessage("Password updated.");
      } else if (method !== "signOut") setMessage("Name saved.");
      if (method !== "signOut")
        notify(
          method === "updateEmail"
            ? "Email request processed."
            : "Account updated.",
        );
    } catch (problem) {
      if (current.current === id) {
        setError(problem);
        notify("Account change failed.", "error");
      }
    } finally {
      lock.current = false;
      if (current.current === id) setBusy(false);
    }
  };
  return (
    <section className="panel settings-card">
      <h2>Account information</h2>
      <p>Signed in as {auth.user?.email}</p>
      <label className="settings-field">
        Email address
        <input type="email" value={auth.user?.email ?? ""} readOnly />
      </label>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run("updateProfile", { fullName: name.trim() });
        }}
      >
        <label className="settings-field">
          Full name
          <input
            disabled={busy || typeof auth.updateProfile !== "function"}
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={200}
          />
        </label>
        <button disabled={busy || typeof auth.updateProfile !== "function"}>
          Save name
        </button>
        {typeof auth.updateProfile !== "function" && (
          <p>Name changes are awaiting the account service.</p>
        )}
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run("updateEmail", { email: email.trim() });
        }}
      >
        <label className="settings-field">
          New email
          <input
            disabled={busy || typeof auth.updateEmail !== "function"}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>
        <button disabled={busy || typeof auth.updateEmail !== "function"}>
          Request email change
        </button>
        {typeof auth.updateEmail !== "function" && (
          <p>Email changes are awaiting the account service.</p>
        )}
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run("updatePassword", { password });
        }}
      >
        <label className="settings-field">
          New password
          <input
            disabled={busy || typeof auth.updatePassword !== "function"}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={8}
          />
        </label>
        <button disabled={busy || typeof auth.updatePassword !== "function"}>
          Update password
        </button>
        {typeof auth.updatePassword !== "function" && (
          <p>Password changes are awaiting the account service.</p>
        )}
      </form>
      <div className="actions">
        <button
          type="button"
          disabled={busy || typeof auth.signOut !== "function"}
          onClick={() => run("signOut")}
        >
          Sign out
        </button>
      </div>
      {busy && <p role="status">Saving account change…</p>}
      {message && <p role="status">{message}</p>}
      {error && <Notice title="Account change failed" error={error} />}
    </section>
  );
}

export default function AccountControls() {
  const { user } = useAppAuth();
  return <AccountControlsForm key={user?.id ?? "signed-out"} />;
}
