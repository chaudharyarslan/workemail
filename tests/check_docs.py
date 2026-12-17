"""Check public documentation links and architecture requirements."""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
for page in [*root.glob("*.md"), *(root / "docs").glob("*.md")]:
    for link in re.findall(r"\]\(([^)]+)\)", page.read_text()):
        if not link.startswith(("https://", "http://", "#")):
            assert (page.parent / link.split("#")[0]).is_file(), (page, link)

for protocol in ("IMAP", "SMTP"):
    for file in ("docs/architecture.md", "docs/product.md", "docs/plan.md"):
        assert protocol in (root / file).read_text(), (file, protocol)
print("Public documentation links and protocol coverage passed")

architecture = (root / "docs/architecture.md").read_text()
pilot, later = architecture.split("## Native client access after the pilot")
schedule = (root / "docs/plan.md").read_text().split("## Full Server and native clients")[0]
for section in (pilot, schedule):
    assert "Stalwart" not in section, "Stalwart must remain post-pilot"
    assert "D1" in section and "R2" in section
assert "PostgreSQL" in later and "roll back" in later and "Stalwart" in later
print("Cloudflare pilot and PostgreSQL upgrade roadmap checks passed")

operations = (root / "docs/operations.md").read_text()
for section in (
    "## Test domain and Cloudflare resources",
    "## Budget and alerts",
    "## Account recovery and backup",
    "## DNS change and rollback",
):
    assert section in operations, f"Missing operations section: {section}"
for requirement in (
    "workemail-site",
    "workemail-pilot-mail",
    "$25 USD per month",
    "second authorized account owner",
    "Never replace apex or existing mailbox MX records",
):
    assert requirement in operations, f"Missing pilot safeguard: {requirement}"
print("Pilot operations plan and recovery safeguards passed")

assert "No Email Routing rule or live inbound route is deployed" in architecture
assert "do not hash raw MIME" in architecture
print("Inbound email remains gated on retry and scanning safeguards")

research = (root / "docs/research.md").read_text()
for requirement in ("Cloudflare Email Routing", "Email Sending is reserved for transactional notifications",
                   "Human-to-human outbound delivery remains a provider decision", "Stalwart"):
    assert requirement in research, f"Missing mail architecture decision: {requirement}"
print("Mail service boundaries and upgrade path are documented")
