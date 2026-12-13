"""Check local documentation links and the ordered WorkEmail task list."""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
for page in [*root.glob("*.md"), *(root / "docs").glob("*.md")]:
    for link in re.findall(r"\]\(([^)]+)\)", page.read_text()):
        if not link.startswith(("https://", "http://", "#")):
            assert (page.parent / link.split("#")[0]).is_file(), (page, link)

tasks = (root / "TODO.md").read_text().split("## Planning work")[1]
seen = set()
for line in tasks.splitlines():
    if not re.search(r"\[[ xX]\]", line):
        continue
    task, *needs = re.findall(r"WE-R?\d+", line)
    assert task not in seen, f"Duplicate {task}"
    assert set(needs) <= seen, f"Unknown or forward dependency in {task}"
    seen.add(task)
assert {f"WE-{n:02}" for n in range(1, 25)} <= seen
for protocol in ("IMAP", "SMTP"):
    for file in ("TODO.md", "docs/architecture.md", "docs/product.md", "docs/plan.md"):
        assert protocol in (root / file).read_text(), (file, protocol)
print(f"Local links, {len(seen)} ordered tasks and protocol coverage passed")
