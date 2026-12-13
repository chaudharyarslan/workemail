const byId = id => document.getElementById(id);
const boxes = document.querySelectorAll("[data-box]");
const threads = [
  { name: "Nora Bell", title: "Moving our launch to Thursday", body: byId("message").textContent, note: byId("context").textContent },
  { name: "Theo Park", title: "New designer invitation", body: "Hello, our designer’s invitation expired. Could you send us a fresh link today?", note: "Check the address with Theo before resending.", mine: true },
  { name: "Maya Shah", title: "November invoice", body: "Thanks for the statement. Could you include our purchase order number on the invoice?", note: "Finance has the purchase order on file." },
  { name: "Ava Hill", title: "Studio planning", body: "I booked the studio for Friday. Can you bring the sketches for our winter campaign?", private: true },
  { name: "Jon Reed", title: "Coffee next week?", body: "Are you free on Tuesday morning? I’d love to catch up before our next project.", private: true },
];
let box = "team";
let selected = threads[0];

function render() {
  const visible = threads.filter(t => box === "me" ? t.private : box === "mine" ? t.mine : !t.private);
  if (!visible.includes(selected)) selected = visible[0];
  for (const button of boxes) button.setAttribute("aria-pressed", String(button.dataset.box === box));
  byId("folder").textContent = { me: "Personal", team: "Support", mine: "Assigned to me" }[box];
  byId("list").replaceChildren(...visible.map(t => {
    const button = document.createElement("button");
    const name = document.createElement("strong");
    name.textContent = t.name;
    button.append(name, t.title);
    button.setAttribute("aria-pressed", String(t === selected));
    button.onclick = () => { selected = t; render(); byId("list").children[visible.indexOf(t)].focus({ preventScroll: true }); };
    return button;
  }));
  const article = document.querySelector("article");
  article.hidden = !selected;
  if (!selected) {
    byId("list").textContent = "Nothing assigned. Pick a conversation in Support.";
    return;
  }
  byId("subject").textContent = selected.title;
  byId("from").textContent = selected.name;
  byId("avatar").textContent = selected.name.split(" ").map(n => n[0]).join("");
  byId("address").textContent = selected.private ? "To alex@example.com" : "To support@example.com";
  byId("message").textContent = selected.body;
  byId("note").hidden = byId("assign").hidden = !!selected.private;
  byId("context").textContent = selected.note || "";
  byId("owner").textContent = selected.private ? "Private" : selected.mine ? "Assigned to you" : "Unassigned";
  byId("assign").textContent = selected.mine ? "Unassign" : "Assign to me";
}
for (const button of boxes) button.onclick = () => { box = button.dataset.box; render(); };
byId("assign").onclick = () => { selected.mine = !selected.mine; render(); };
render();
