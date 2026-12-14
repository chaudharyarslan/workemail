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
