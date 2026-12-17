"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Identity = { email: string | null; name: string | null };
type Mailbox = { id: string; address: string; kind: "personal" | "shared" };

export default function WorkspacePreview() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [state, setState] = useState<"loading" | "signed-in" | "empty" | "signed-out" | "unavailable">("loading");

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/me", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/mailboxes", { credentials: "same-origin", cache: "no-store" }),
    ]).then(async ([meResponse, mailboxResponse]) => {
        if (!active) return;
        if (meResponse.status === 401 || mailboxResponse.status === 401) { setState("signed-out"); return; }
        if (!meResponse.ok || !mailboxResponse.ok) { setState("unavailable"); return; }
        const [me, granted] = await Promise.all([meResponse.json(), mailboxResponse.json()]) as [Identity, Mailbox[]];
        setIdentity(me);
        setMailboxes(granted);
        setState(granted.length ? "signed-in" : "empty");
      })
      .catch(() => { if (active) setState("unavailable"); });
    return () => { active = false; };
  }, []);

  return <div className="workspace-preview">
    <header className="workspace-header"><Link href="/" className="workspace-brand">WorkEmail</Link><span>Early access preview</span></header>
    <section className="workspace-content">
      <p className="workspace-eyebrow">YOUR WORKSPACE</p>
      <h1>Welcome to WorkEmail</h1>
      <p className="workspace-intro">A secure home for your team’s email and collaboration.</p>
      <section className="workspace-card" aria-live="polite">
        {state === "loading" && <p>Checking your sign-in…</p>}
        {state === "signed-out" && <><h2>Sign in required</h2><p>Sign in through your organization’s Cloudflare Access page to open this preview.</p></>}
        {state === "unavailable" && <><h2>Preview unavailable</h2><p>We couldn’t verify your session. Check the Worker API and try again.</p></>}
        {state === "signed-in" && <><h2>Your mailboxes</h2><p className="workspace-member">Signed in as {identity?.name || identity?.email || "WorkEmail member"}</p><ul className="workspace-mailboxes">{mailboxes.map(mailbox => <li key={`${mailbox.kind}:${mailbox.address}`}><span>{mailbox.address}</span><small>{mailbox.kind === "shared" ? "Shared inbox" : "Personal inbox"}</small></li>)}</ul></>}
        {state === "empty" && <><h2>No mailboxes assigned yet</h2><p>You’re signed in as {identity?.name || identity?.email || "a WorkEmail member"}, but don’t have access to an inbox yet. Ask your organization admin to grant mailbox access.</p></>}
      </section>
      <div className="workspace-links"><Link className="workspace-back" href="/workspace/setup">Configure organization and domain</Link><Link className="workspace-back" href="/">Explore the inbox demo</Link></div>
    </section>
  </div>;
}
