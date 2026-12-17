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
schedule = (root / "docs/plan.md").read_text().split("## Required post-pilot")[0]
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
    "has not been verified",
    "Never replace apex or existing mailbox MX records",
):
    assert requirement in operations, f"Missing pilot safeguard: {requirement}"
print("Pilot operations plan and recovery safeguards passed")

assert "No Email Routing rule or live inbound route is deployed" in architecture
assert "do not hash raw MIME" in architecture
print("Inbound email remains gated on retry and scanning safeguards")

delivery_review = (root / "docs/research.md").read_text().split("## Managed delivery review")[1]
for requirement in ("Cloudflare Email Service", "Postmark", "Mailgun / Sinch Email", "Amazon SES",
                   "no managed provider is approved", "No messages were sent"):
    assert requirement in delivery_review, f"Missing delivery review finding: {requirement}"
print("Human email delivery provider decision remains gated")
