"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

type Organization = { id: string; name: string; role: string };
type Domain = { id: string; domain: string; verified: boolean; verification: { type: "TXT"; name: string; value: string }; lastCheckedAt: number | null };
type Mailbox = { id: string; address: string; kind: "personal" | "shared" };
type Snapshot = {
  ownershipVerified: boolean;
  mx: string[];
  mxStatus: "missing" | "cloudflare" | "conflict";
  spf: string[];
  spfStatus: "missing" | "cloudflare" | "existing";
  dmarc: string[];
  dmarcPolicy: string | null;
  dmarcStatus: "missing" | "present" | "invalid";
  dkimStatus: "provider_required";
};
type CloudflareRecord = { type?: string; name?: string; content?: string; priority?: number; ttl?: number };
type CloudflarePlan = {
  required: CloudflareRecord[]; present: CloudflareRecord[]; missing: CloudflareRecord[]; conflicts: string[];
  canEnable: boolean; existing: CloudflareRecord[];
};
type CloudflarePreview = {
  domain: string; zone: { id: string; name: string }; routingEnabled: boolean; workerReady: boolean;
  mailboxCount: number; missingScopes: string[]; changesPermitted: boolean; plan: CloudflarePlan;
};

const describe = (status: string) => ({
  missing: "Not found", cloudflare: "Cloudflare record found", conflict: "Conflicting mail provider detected",
  existing: "Existing SPF needs provider review", present: "Found", invalid: "Needs review",
}[status] ?? status);

export default function OrganizationSetup() {
  const [email, setEmail] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [domains, setDomains] = useState<Domain[]>([]);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot>>({});
  const [organizationName, setOrganizationName] = useState("");
  const [domainInput, setDomainInput] = useState("");
  const [mailboxInput, setMailboxInput] = useState("");
  const [mailboxKind, setMailboxKind] = useState<"personal" | "shared">("personal");
  const [status, setStatus] = useState<"loading" | "ready" | "signed-out" | "unavailable">("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [cloudflareConnected, setCloudflareConnected] = useState(false);
  const [cloudflareMissingScopes, setCloudflareMissingScopes] = useState<string[]>([]);
  const [cloudflarePreviews, setCloudflarePreviews] = useState<Record<string, CloudflarePreview>>({});

  async function loadDomains(orgId: string) {
    const response = await fetch(`/api/setup/domains?organizationId=${encodeURIComponent(orgId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load domain setup.");
    setDomains(await response.json() as Domain[]);
  }

  async function loadMailboxes(orgId: string) {
    const response = await fetch(`/api/setup/mailboxes?organizationId=${encodeURIComponent(orgId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load mailboxes.");
    setMailboxes(await response.json() as Mailbox[]);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/me", { cache: "no-store" }),
      fetch("/api/setup/organizations", { cache: "no-store" }),
    ]).then(async ([meResponse, orgResponse]) => {
      if (!active) return;
      if (meResponse.status === 401 || orgResponse.status === 401) { setStatus("signed-out"); return; }
      if (!meResponse.ok || !orgResponse.ok) { setStatus("unavailable"); return; }
      const me = await meResponse.json() as { email?: string };
      const orgs = await orgResponse.json() as Organization[];
      setEmail(me.email ?? "");
      setOrganizations(orgs);
      setOrganizationId(orgs[0]?.id ?? "");
      setStatus("ready");
    }).catch(() => { if (active) setStatus("unavailable"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!organizationId || status !== "ready") { setDomains([]); setMailboxes([]); return; }
    let active = true;
    Promise.all([loadDomains(organizationId), loadMailboxes(organizationId)])
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [organizationId, status]);

  useEffect(() => {
    if (!organizationId || status !== "ready") { setCloudflareConnected(false); return; }
    let active = true;
    fetch(`/api/setup/cloudflare/status?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Cloudflare connection status is unavailable.");
        return response.json() as Promise<{ connected: boolean; missingForAutomation?: string[] }>;
      })
      .then(result => {
        if (active) {
          setCloudflareConnected(result.connected);
          setCloudflareMissingScopes(result.missingForAutomation ?? []);
        }
      })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [organizationId, status]);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("cloudflare");
    if (result === "connected") setMessage("Cloudflare is connected. Preview its exact routing DNS requirements for a verified domain.");
    else if (result === "denied") setMessage("Cloudflare setup was denied because the signed-in identity no longer has organization admin access.");
    else if (result === "expired") setMessage("Cloudflare authorization expired before completing. Start the connection again.");
    else if (result === "failed") setMessage("Cloudflare connection did not complete. Check the OAuth client configuration and try again.");
  }, []);

  async function bootstrap(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/bootstrap", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: organizationName }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === "owner_identity_not_allowed"
        ? "This Access identity is not the configured bootstrap owner. Check the approved owner email with your deployment admin."
        : result.error === "bootstrap_already_completed" ? "First-run setup is already complete. Reload the page to continue."
          : "Organization setup could not be completed.");
      const org = result.organization as Organization;
      setOrganizations([org]); setOrganizationId(org.id); setMessage("Organization created. Next, verify the domain you plan to use.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Setup failed."); }
    finally { setBusy(false); }
  }

  async function addDomain(event: FormEvent) {
    event.preventDefault(); if (!organizationId) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/domains", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, domain: domainInput }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not add this domain. Check the domain and your organization role.");
      setDomains(current => [...current.filter(domain => domain.id !== result.id), result as Domain]);
      setDomainInput(""); setMessage("Domain added. Publish the TXT challenge, then check DNS. No DNS records were changed by WorkEmail.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Domain setup failed."); }
    finally { setBusy(false); }
  }

  async function addMailbox(event: FormEvent, domain: Domain) {
    event.preventDefault(); if (!organizationId) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/mailboxes", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, domainId: domain.id, localPart: mailboxInput, kind: mailboxKind }),
      });
      const result = await response.json() as Mailbox & { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error === "verified_domain_required"
        ? "Verify this domain before creating a mailbox."
        : result.error === "invalid_mailbox_name" ? result.message || "Enter a valid mailbox name.":
          "That mailbox already exists or could not be created.");
      setMailboxes(current => [...current.filter(item => item.id !== result.id), result]);
      setMailboxInput("");
      setMessage(`${result.address} is ready. Access has been granted to your signed-in admin identity.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Mailbox setup failed."); }
    finally { setBusy(false); }
  }

  async function checkDomain(domain: Domain) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/setup/domains/${encodeURIComponent(domain.id)}/check?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST", cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error("DNS could not be checked. Try again in a few minutes.");
      setSnapshots(current => ({ ...current, [domain.id]: result as Snapshot }));
      setDomains(current => current.map(item => item.id === domain.id ? { ...item, verified: result.ownershipVerified, lastCheckedAt: result.checkedAt } : item));
      setMessage(result.ownershipVerified ? "Ownership confirmed. DNS inventory is read-only; review any existing mail records before continuing." : "TXT challenge not found yet. DNS can take time to propagate; check again later.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "DNS check failed."); }
    finally { setBusy(false); }
  }

  async function verifyDomainWithCloudflare(domain: Domain) {
    if (!organizationId) return;
    const confirmation = window.prompt(`Type ${domain.domain} to add its WorkEmail verification TXT record in Cloudflare.`);
    if (confirmation?.trim().toLowerCase() !== domain.domain) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/cloudflare/verify-domain", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, domainId: domain.id, confirmDomain: confirmation }),
      });
      const result = await response.json() as { error?: string; missingScopes?: string[] };
      if (!response.ok) throw new Error(result.error === "cloudflare_permissions_missing"
        ? `Reconnect Cloudflare with these permissions: ${(result.missingScopes ?? []).join(", ")}.`
        : result.error === "cloudflare_operation_denied" ? "Cloudflare denied this request. Check the OAuth grant and the account's access to this zone."
        : result.error === "domain_confirmation_mismatch" ? "The domain confirmation did not match."
          : "Cloudflare could not add the domain verification record. Check the zone and permissions.");
      setDomains(current => current.map(item => item.id === domain.id ? { ...item, verified: true } : item));
      setMessage("Domain ownership verified through Cloudflare. The verification TXT record is in place.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Cloudflare domain verification failed."); }
    finally { setBusy(false); }
  }

  async function connectCloudflare() {
    if (!organizationId) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/cloudflare/authorize", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId }),
      });
      const result = await response.json() as { authorizationUrl?: string };
      if (!response.ok || !result.authorizationUrl) throw new Error("Cloudflare authorization is unavailable. The deployment may need its OAuth client configured.");
      window.location.assign(result.authorizationUrl);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Cloudflare authorization could not start."); setBusy(false); }
  }

  async function previewCloudflare(domain: Domain) {
    if (!organizationId) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/cloudflare/preview", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, domainId: domain.id }),
      });
      const result = await response.json() as CloudflarePreview & { error?: string };
      if (!response.ok) throw new Error(result.error === "matching_active_cloudflare_zone_required"
        ? "No active Cloudflare DNS zone exactly matches this verified domain."
        : result.error === "cloudflare_permissions_missing" ? `Reconnect Cloudflare with these permissions: ${(result.missingScopes ?? []).join(", ")}.`
          : result.error === "cloudflare_operation_denied" ? "Cloudflare denied this request. Check the OAuth grant and zone access."
            : "Cloudflare DNS preview failed. Check the OAuth client setup and try again.");
      setCloudflarePreviews(current => ({ ...current, [domain.id]: result }));
      setMessage(result.plan.conflicts.length ? "Cloudflare records were read. Resolve the listed mail DNS conflicts before planning any change." : "Cloudflare records were read. No DNS changes were made.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Cloudflare DNS preview failed."); }
    finally { setBusy(false); }
  }

  async function onboardCloudflare(domain: Domain) {
    if (!organizationId) return;
    const confirmation = window.prompt(`This will enable Cloudflare Email Routing and change mail DNS for ${domain.domain}. Type the domain to continue.`);
    if (confirmation?.trim().toLowerCase() !== domain.domain) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/cloudflare/onboard", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, domainId: domain.id, confirmDomain: confirmation }),
      });
      const result = await response.json() as { error?: string; missingScopes?: string[]; enabled?: boolean; dnsReady?: boolean; mailboxRules?: number; plan?: CloudflarePlan };
      if (!response.ok) throw new Error(result.error === "cloudflare_permissions_missing"
        ? `Reconnect Cloudflare with these permissions: ${(result.missingScopes ?? []).join(", ")}.`
        : result.error === "cloudflare_operation_denied" ? "Cloudflare denied the setup request. Check the OAuth grant and the account's access to this zone."
        : result.error === "inbound_worker_not_ready" ? "The inbound mail Worker has not passed its deployment and isolated delivery checks yet."
          : result.error === "dns_conflicts_require_review" ? "Existing mail DNS conflicts block setup. Review the Cloudflare preview; WorkEmail did not replace those records."
            : result.error === "configured_mailbox_required" ? "Add at least one mailbox for this domain before enabling inbound routing."
              : "Cloudflare onboarding did not finish. Refresh the DNS preview before retrying.");
      if (result.plan) setCloudflarePreviews(current => ({ ...current, [domain.id]: {
        domain: domain.domain, zone: current[domain.id]?.zone ?? { id: "", name: domain.domain },
        routingEnabled: result.enabled === true, workerReady: true, mailboxCount: result.mailboxRules ?? 0, missingScopes: [],
        changesPermitted: false, plan: result.plan!,
      } }));
      setMessage(result.enabled && result.dnsReady ? "Cloudflare Email Routing is enabled. MX, SPF and DKIM records and mailbox Worker rules are configured." : "Cloudflare setup returned. Review DNS status before routing mail.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Cloudflare onboarding failed."); }
    finally { setBusy(false); }
  }

  async function disconnectCloudflare() {
    if (!organizationId || !window.confirm("Disconnect Cloudflare from this organization? This revokes the stored OAuth grant where possible. DNS will not change.")) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/setup/cloudflare/disconnect", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId }),
      });
      const result = await response.json() as { providerRevoked?: boolean };
      setCloudflareConnected(false); setCloudflarePreviews({});
      setMessage(result.providerRevoked ? "Cloudflare was disconnected and its OAuth tokens revoked." : "Local connection removed. Provider revocation could not be confirmed; revoke WorkEmail in Cloudflare authorized applications.");
    } catch { setMessage("Cloudflare could not be disconnected. Try again."); }
    finally { setBusy(false); }
  }

  const selectedOrganization = organizations.find(org => org.id === organizationId);

  return <div className="setup-page">
    <header className="setup-topbar"><Link href="/workspace" className="setup-brand">WorkEmail</Link><span>Organization setup</span><Link href="/workspace" className="setup-back">Back to workspace</Link></header>
    <main className="setup-main">
      <p className="setup-eyebrow">FIRST-RUN CONFIGURATION</p>
      <h1>Set up your organization</h1>
      <p className="setup-lede">Verify ownership and review mail DNS before routing or sending anything.</p>

      {status === "loading" && <section className="setup-card" role="status">Checking your sign-in…</section>}
      {status === "signed-out" && <section className="setup-card"><h2>Sign in required</h2><p>Use the Cloudflare Access or organization identity-provider login for this workspace.</p></section>}
      {status === "unavailable" && <section className="setup-card"><h2>Setup is unavailable</h2><p>We could not verify your session or load organization setup.</p></section>}

      {status === "ready" && <>
        <section className="setup-card setup-security">
          <span className="setup-step">ACCOUNT SECURITY</span><h2>Sign in with your organization identity</h2>
          <p>{email ? `Signed in as ${email}.` : "Your Access identity is verified."} Cloudflare Access OTP or your configured identity provider manages passwords and MFA. WorkEmail does not store an admin password.</p>
        </section>

        {!organizations.length && <section className="setup-card">
          <span className="setup-step">01 · ORGANIZATION OWNER</span><h2>Create the first organization</h2>
          <p>Only the email configured as <code>BOOTSTRAP_OWNER_EMAIL</code> can complete the one-time owner bootstrap.</p>
          <form onSubmit={bootstrap} className="setup-form"><label>Organization name<input required maxLength={120} value={organizationName} onChange={event => setOrganizationName(event.target.value)} placeholder="Northwind Studio" /></label><button disabled={busy}>Create organization</button></form>
        </section>}

        {!!organizations.length && <>
          {organizations.length > 1 && <label className="setup-org-picker">Organization<select value={organizationId} onChange={event => setOrganizationId(event.target.value)}>{organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>}
          {selectedOrganization && selectedOrganization.role !== "owner" && selectedOrganization.role !== "admin"
            ? <section className="setup-card"><h2>Administrator access required</h2><p>Ask an organization owner or admin to configure domains.</p></section>
            : <>
              <section className="setup-card">
                <span className="setup-step">01 · DOMAIN OWNERSHIP</span><h2>Add a domain</h2>
                <p>WorkEmail creates a unique verification TXT record. It will not edit your DNS.</p>
                <form onSubmit={addDomain} className="setup-form"><label>Domain name<input required autoComplete="url" value={domainInput} onChange={event => setDomainInput(event.target.value)} placeholder="example.com" /></label><button disabled={busy}>Add domain</button></form>
              </section>
              {domains.map(domain => {
                const snapshot = snapshots[domain.id];
                return <section className="setup-card setup-domain" key={domain.id}>
                  <div className="setup-domain-heading"><div><span className="setup-step">DOMAIN</span><h2>{domain.domain}</h2></div><span className={domain.verified ? "setup-badge ready" : "setup-badge pending"}>{domain.verified ? "Ownership verified" : "Verification pending"}</span></div>
                <p>Verify this domain manually with the TXT record, or connect Cloudflare to publish it automatically.</p>
                  <dl className="setup-record"><div><dt>Type</dt><dd>TXT</dd></div><div><dt>Name</dt><dd><code>{domain.verification.name}</code></dd></div><div><dt>Value</dt><dd><code>{domain.verification.value}</code></dd></div></dl>
                {!domain.verified && cloudflareConnected && <button className="setup-secondary" disabled={busy} onClick={() => verifyDomainWithCloudflare(domain)}>Verify and add TXT in Cloudflare</button>}
                  <div className="setup-mailboxes">
                    <h3>Mailboxes for {domain.domain}</h3>
                    {mailboxes.filter(mailbox => mailbox.address.toLowerCase().endsWith(`@${domain.domain.toLowerCase()}`)).length
                      ? <ul>{mailboxes.filter(mailbox => mailbox.address.toLowerCase().endsWith(`@${domain.domain.toLowerCase()}`)).map(mailbox => <li key={mailbox.id}><code>{mailbox.address}</code> · {mailbox.kind}</li>)}</ul>
                      : <p>No mailboxes configured.</p>}
                    <form onSubmit={event => addMailbox(event, domain)} className="setup-form">
                      <label>Address<input required maxLength={64} value={mailboxInput} onChange={event => setMailboxInput(event.target.value)} placeholder="hello" aria-label={`Mailbox address at ${domain.domain}`} /></label>
                      <label>Type<select value={mailboxKind} onChange={event => setMailboxKind(event.target.value as "personal" | "shared")}><option value="personal">Personal</option><option value="shared">Shared</option></select></label>
                      <button disabled={busy || !domain.verified}>Add mailbox</button>
                    </form>
                    {!domain.verified && <small>Verify domain ownership before creating mailboxes.</small>}
                  </div>
                  <button className="setup-secondary" disabled={busy} onClick={() => checkDomain(domain)}>Check DNS records</button>
                  {domain.verified && cloudflareConnected && <button className="setup-secondary" disabled={busy} onClick={() => previewCloudflare(domain)}>Preview Cloudflare routing records</button>}
                  {snapshot && <div className="setup-dns-results" aria-live="polite">
                    <h3>Read-only DNS review</h3>
                    {!snapshot.ownershipVerified && <p className="setup-warning">Ownership TXT not found. Keep existing mail DNS unchanged.</p>}
                    {snapshot.mxStatus === "conflict" && <p className="setup-warning">Existing non-Cloudflare MX detected. Email Routing setup must stop until a reviewed migration is planned.</p>}
                    <dl className="setup-record"><div><dt>Inbound MX</dt><dd>{describe(snapshot.mxStatus)}{snapshot.mx.map(value => <code key={value}>{value}</code>)}</dd></div><div><dt>SPF</dt><dd>{describe(snapshot.spfStatus)}{snapshot.spf.map(value => <code key={value}>{value}</code>)}</dd></div><div><dt>DKIM</dt><dd>Exact selector and key required from the selected provider.</dd></div><div><dt>DMARC</dt><dd>{describe(snapshot.dmarcStatus)}{snapshot.dmarcPolicy && ` · policy ${snapshot.dmarcPolicy}`}{snapshot.dmarc.map(value => <code key={value}>{value}</code>)}</dd></div></dl>
                  </div>}
                  {cloudflarePreviews[domain.id] && <div className="setup-dns-results" aria-live="polite">
                    <h3>Cloudflare Email Routing setup · {cloudflarePreviews[domain.id].zone.name}</h3>
                    <p>Cloudflare supplies the exact MX, SPF, and DKIM records for this zone. Review the required and existing values before enabling routing.</p>
                    <dl className="setup-record">{cloudflarePreviews[domain.id].plan.required.map((record, index) => <div key={`${record.type}-${record.name}-${index}`}><dt>{record.type}</dt><dd><code>{record.name} → {record.content}{record.priority === undefined ? "" : ` · priority ${record.priority}`}</code></dd></div>)}</dl>
                    <h3>Current mail records</h3>
                    {cloudflarePreviews[domain.id].plan.existing.length
                      ? <dl className="setup-record">{cloudflarePreviews[domain.id].plan.existing.map((record, index) => <div key={`existing-${record.type}-${record.name}-${index}`}><dt>{record.type}</dt><dd><code>{record.name} → {record.content}{record.priority === undefined ? "" : ` · priority ${record.priority}`}</code></dd></div>)}</dl>
                      : <p>No current MX, SPF, DMARC, or DKIM records were returned for the names checked.</p>}
                    {cloudflarePreviews[domain.id].plan.conflicts.map(conflict => <p className="setup-warning" key={conflict}>{conflict}</p>)}
                    {!cloudflarePreviews[domain.id].plan.conflicts.length && <p>{cloudflarePreviews[domain.id].routingEnabled
                      ? "Cloudflare Email Routing is already enabled for this zone."
                      : `${cloudflarePreviews[domain.id].plan.missing.length} required record(s) will be managed by Cloudflare when routing is enabled.`}</p>}
                    {!!cloudflarePreviews[domain.id].missingScopes.length && <p className="setup-warning">Reconnect with these Cloudflare permissions to automate setup: {cloudflarePreviews[domain.id].missingScopes.join(", ")}.</p>}
                    {!cloudflarePreviews[domain.id].workerReady && <p className="setup-warning">Inbound routing stays locked until the WorkEmail mail Worker is deployed and passes isolated delivery and retry tests.</p>}
                    {cloudflarePreviews[domain.id].changesPermitted && !cloudflarePreviews[domain.id].routingEnabled && <button disabled={busy} onClick={() => onboardCloudflare(domain)}>Enable Email Routing and configure records</button>}
                  </div>}
                </section>;
              })}
              <section className="setup-card setup-gates">
                <span className="setup-step">02 · MAIL SERVICE</span><h2>Keep receive and send setup separate</h2>
                <div><b>Cloudflare account connection</b><p>{cloudflareConnected ? "Connected. WorkEmail checks granted scopes and matches only the exact active Cloudflare zone for a verified domain." : "Connect Cloudflare to verify domain ownership and preview mail DNS. Automated setup needs Zone Read, Zone Settings Read/Write, DNS Read/Write, and Email Routing Rules Write."}</p>{cloudflareConnected && !!cloudflareMissingScopes.length && <p className="setup-warning">Missing permissions: {cloudflareMissingScopes.join(", ")}. Update the OAuth client, then reconnect to grant them.</p>}{cloudflareConnected && !!cloudflareMissingScopes.length && <button className="setup-secondary" disabled={busy} onClick={connectCloudflare}>Reconnect Cloudflare permissions</button>}{cloudflareConnected ? <button className="setup-secondary" disabled={busy} onClick={disconnectCloudflare}>Disconnect Cloudflare</button> : <button className="setup-secondary" disabled={busy} onClick={connectCloudflare}>Connect Cloudflare</button>}</div>
                <div><b>Cloudflare Email Routing</b><p>For each configured mailbox, WorkEmail can create a Worker routing rule. Cloudflare then enables routing and manages its inbound MX, SPF and DKIM records after a conflict check and exact-domain confirmation.</p></div>
                <div><b>Outbound email</b><p>Human sending stays disabled until a provider is approved. Cloudflare Email Sending is for transactional mail, not regular user mail.</p></div>
                <small>DNS automation and inbound routing activate only after the WorkEmail email handler is deployed and passes isolated tests.</small>
              </section>
            </>}
        </>}
      </>}
      {message && <p className="setup-message" role="status">{message}</p>}
    </main>
  </div>;
}
