"use client";

import { useState } from "react";
import { Archive, ArrowLeft, Check, Inbox, Mail, MailOpen, Moon, Reply, Search, Star, Sun, Users } from "lucide-react";

const initial = [
  { id: 1, name: "Nora Bell", subject: "Launch review on Thursday", time: "10:42", text: "Could we move the launch review to Thursday morning? Our team has a few final changes to the landing page.\n\nWould 10 am Pacific work for you?", unread: true, starred: true },
  { id: 2, name: "Theo Park", subject: "New designer invitation", time: "10:15", text: "The invitation for our new designer expired. Could you send another one today?", unread: true, starred: false },
  { id: 3, name: "Maya Shah", subject: "November statement", time: "9:28", text: "Thanks for sharing the statement. Can you include our purchase order number on the invoice?", unread: false, starred: false },
  { id: 4, name: "Leo Chen", subject: "Mobile navigation feedback", time: "Mon", text: "The new navigation works beautifully on mobile. Thanks for turning this around so quickly.", unread: false, starred: true },
  { id: 5, name: "Ava Hill", subject: "Studio planning", time: "Mon", text: "I booked the studio for our planning afternoon. Please bring your notes on the winter campaign.", unread: false, starred: false },
].map(item => ({ ...item, archived: false, draft: "" }));

const folders = [
  { label: "Inbox", icon: Inbox },
  { label: "Starred", icon: Star },
  { label: "Archive", icon: Archive },
];

export default function Home() {
  const [rows, setRows] = useState(initial);
  const [folder, setFolder] = useState("Inbox");
  const [selected, select] = useState(1);
  const [query, search] = useState("");
  const [mobile, open] = useState(false);
  const [dark, theme] = useState(false);
  const filtered = rows.filter(row => (folder === "Starred" ? row.starred : row.archived === (folder === "Archive"))
    && [row.name, row.subject, row.text].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const active = filtered.find(row => row.id === selected) ?? filtered[0];
  function update(id: number, changes: Partial<typeof initial[number]>) {
    setRows(rows.map(row => row.id === id ? { ...row, ...changes } : row));
  }
  return <main className={dark ? "dark" : ""} data-reading={mobile && !!active}>
    <nav>
      <div className="brand"><Mail size={30}/>WorkEmail</div>
      <p className="team"><Users size={16}/> Northwind Studio</p>
      {folders.map(({ label, icon: Icon }) =>
        <button key={label} aria-pressed={folder === label} onClick={() => { setFolder(label); search(""); select(0); open(false); }}>
          <Icon size={18}/>{label}
          {label === "Inbox" && <small>{rows.filter(row => row.unread && !row.archived).length}</small>}
        </button>)}
      <a className="preview-link" href="/workspace">Workspace sign-in preview</a>
      <button className="theme" onClick={() => theme(!dark)} aria-label="Toggle theme">{dark ? <Sun/> : <Moon/>}<span>{dark ? "Light" : "Dark"} mode</span></button>
    </nav>
    <section>
      <header><h2>{folder}</h2><small>Local demo</small></header>
      <label><Search size={17}/><input type="search" placeholder="Search conversations" aria-label="Search conversations" value={query} onChange={e => search(e.target.value)}/></label>
      {filtered.map(row => <button className="thread" key={row.id} aria-current={active?.id === row.id}
        onClick={() => { select(row.id); update(row.id, { unread:false }); open(true); }}>
        <time>{row.time}</time><b>{row.unread && <span aria-label="Unread">● </span>}{row.name}</b>
        <div>{row.starred && <Star size={13} color="#cc8711" fill="#efb542"/>} {row.subject}</div>
        <div className="preview">{row.text}</div>
      </button>)}
      {!active && <p role="status">No conversations here.</p>}
    </section>
    {active && <article>
      <header>
        <button className="back" aria-label="Back to list" onClick={() => open(false)}><ArrowLeft/></button>
        <button aria-label="Star" aria-pressed={active.starred} onClick={() => update(active.id, { starred:!active.starred })}><Star size={18}/></button>
        <button onClick={() => update(active.id, { unread:!active.unread })}><MailOpen size={18}/>{active.unread ? "Mark read" : "Mark unread"}</button>
        <button onClick={() => { update(active.id, { archived:!active.archived }); open(false); }}><Archive size={18}/>{active.archived ? "Restore" : "Archive"}</button>
      </header>
      <div className="letter">
        <h1>{active.subject}</h1>
        <div className="sender"><i>{active.name.split(" ").map(n => n[0])}</i><div><b>{active.name}</b><br/><small>To support@example.com</small></div><time>{active.time}</time></div>
        <p>Hi team,{"\n\n"}{active.text}{"\n\n"}Thanks,{"\n"}{active.name.split(" ")[0]}</p>
        <div className="draft">
          <b><Reply size={16}/> Reply to {active.name}</b>
          <textarea aria-label="Reply draft" value={active.draft} onChange={e => update(active.id, { draft:e.target.value })} placeholder="Write a reply…"/>
          <small>{active.draft && <Check size={14}/>} Demo only · Drafts clear on reload · Sending off</small>
        </div>
      </div>
    </article>}
  </main>;
}
