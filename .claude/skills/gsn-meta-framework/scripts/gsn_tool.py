#!/usr/bin/env python3
"""gsn_tool.py — utilities for .gsn DSL files (GSN Assurance VS Code extension format).

Subcommands:
  uuid     Generate fresh UUID v4 values (batch).
  lint     Validate a .gsn file: indentation, required fields, UUID uniqueness/format,
           nesting sanity, support cardinality, artifact existence, depth/fan-out advisories.
  mermaid  Convert a .gsn file to a Mermaid flowchart.
  stats    Report node counts, max depth, fan-out range, and evidence debt
           (goals ToBeDeveloped, split into exploring / unexplored).
  selftest Run the linter against inline fixtures (guards the checks themselves).

Stdlib only. Exit code 0 = OK (lint: no errors; warnings allowed), 1 = errors found / bad input.

## Support cardinality (why the zero cases are checked)

A goal supported by nothing has no node to inspect, so every check written against
*present* content passes it silently — the empty branch reads exactly like a finished
one. The linter therefore iterates over the *required kinds* of support, not over the
children that happen to exist, and a zero must be declared rather than inferred:

  supported     ≥1 strategy, ≥1 solution, or ≥1 sub-goal under the goal.
  declared zero the goal carries exactly one `support-*` label (below).

The two declared zeros are different engineering states with different next actions,
and the trees already distinguished them in prose ("証拠予定:" vs "プレースホルダ:").
The labels lift that prose convention into something machine-checkable:

  support-exploring   探索中 — the check that would settle this goal is named in a child
                      assumption, but has not been executed. Next action: run/write it.
                      Requires ≥1 assumption child; without one the label is a costume.
  support-unexplored  未探索 — nothing has been named yet. Next action: decide what would
                      settle it. Not falsifiable, and honest about being so.

Collapsing the two into a single `state ToBeDeveloped` makes evidence debt
uninterpretable: "9/15 ToBeDeveloped" says nothing about how much is in flight.
"""

import argparse
import os
import re
import sys
import tempfile
import uuid as uuidlib
from datetime import date
from dataclasses import dataclass, field

TYPES = {"goal", "strategy", "solution", "context", "assumption", "justification"}
STATES = {"Approved", "Disapproved", "UnderReview", "ToBeReviewed", "ToBeDeveloped"}
SUPPORT_LABELS = {"support-exploring", "support-unexplored"}
# ADR-187: the ADR's Status is read from the ADR. A copy on the top goal is a second
# source that drifts (ADR-181 kept `proposed` after it was Accepted).
STATUS_LABELS = {"proposed", "draft", "accepted", "implemented", "partially-implemented",
                 "superseded", "deprecated", "rejected"}
# ADR-187: waiting for the owner to use the thing for real. The wait leaves no trace in
# the repo, so its expiry is a date (`満期=DATE:YYYY-MM-DD`, evaluated by check-gsn-debt).
OWNER_TRIAL = "owner-trial"
# Both waits carry a date (ADR-187 D3). The date never fails the gate; it is the day the
# owner is told again (the daily digest issue, `review --open`).
OWNER_WAITS = ("owner-decision", OWNER_TRIAL)
EXPIRY_DATE_RE = re.compile(r"満期=DATE:\d{4}-\d{2}-\d{2}")
URL_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")
UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

MERMAID_SHAPE = {  # (open, close) per GSN node convention approximations
    "goal": ("[", "]"),          # rectangle
    "strategy": ("[/", "/]"),    # parallelogram
    "solution": ("((", "))"),    # circle
    "context": ("([", "])"),     # stadium
    "assumption": ("([", "])"),
    "justification": ("([", "])"),
}


@dataclass
class Node:
    ntype: str
    ident: str
    line: int
    indent: int
    uuid: str = ""
    summary: str = ""
    state: str = ""
    labels: list = field(default_factory=list)
    artifacts: list = field(default_factory=list)  # (lineno, path) pairs
    children: list = field(default_factory=list)
    parent: "Node" = None

    def count_kids(self, ntype):
        return sum(1 for c in self.children if c.ntype == ntype)

    def support_labels(self):
        return [l for l in self.labels if l in SUPPORT_LABELS]


@dataclass
class Model:
    namespace: str = ""
    roots: list = field(default_factory=list)
    nodes: list = field(default_factory=list)
    errors: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    # Shape advice (depth, fan-out, goal→goal). Dropped for ADR trees (ADR-187 D5): their
    # skeleton is fixed by schema-adr or frozen as a record, so nobody acts on it and it
    # only buries the warnings someone would act on.
    advisory: list = field(default_factory=list)


def parse(path):
    m = Model()
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.readlines()
    except OSError as e:
        m.errors.append(f"cannot read {path}: {e}")
        return m

    stack = []  # nodes by increasing indent
    current = None
    in_artifacts = False

    for lineno, raw in enumerate(lines, 1):
        line = raw.rstrip("\n")
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip(" "))
        if "\t" in line[:indent + 1]:
            m.errors.append(f"line {lineno}: tab character in indentation (use 4 spaces)")
            continue
        stripped = line.strip()
        tokens = stripped.split(None, 1)
        head = tokens[0]

        if head == "GOALS":
            if m.namespace:
                m.warnings.append(f"line {lineno}: multiple GOALS namespaces; only the first is used by convention")
            else:
                m.namespace = tokens[1].strip() if len(tokens) > 1 else ""
                if not m.namespace:
                    m.errors.append(f"line {lineno}: GOALS keyword without a namespace name")
            in_artifacts = False
            continue

        if head in TYPES:
            in_artifacts = False
            if indent % 4 != 0:
                m.errors.append(f"line {lineno}: entity indent {indent} is not a multiple of 4")
            ident = tokens[1].strip() if len(tokens) > 1 else ""
            node = Node(ntype=head, ident=ident, line=lineno, indent=indent)
            if not ident:
                m.errors.append(f"line {lineno}: {head} entity has no identifier")
            elif not IDENT_RE.match(ident):
                m.errors.append(f"line {lineno}: identifier '{ident}' contains spaces or invalid characters")
            # attach to hierarchy
            while stack and stack[-1].indent >= indent:
                stack.pop()
            if stack:
                node.parent = stack[-1]
                stack[-1].children.append(node)
            else:
                m.roots.append(node)
            stack.append(node)
            m.nodes.append(node)
            current = node
            continue

        # property lines belong to the current entity
        if current is None:
            m.errors.append(f"line {lineno}: content before any entity: '{stripped[:40]}'")
            continue

        if head == "uuid":
            in_artifacts = False
            current.uuid = tokens[1].strip() if len(tokens) > 1 else ""
        elif head == "summary":
            in_artifacts = False
            val = tokens[1].strip() if len(tokens) > 1 else ""
            if not (val.startswith('"') and val.endswith('"') and len(val) >= 2):
                m.errors.append(f"line {lineno}: summary must be a double-quoted string")
            current.summary = val.strip('"')
        elif head == "state":
            in_artifacts = False
            current.state = tokens[1].strip() if len(tokens) > 1 else ""
            if current.state not in STATES:
                m.errors.append(
                    f"line {lineno}: invalid state '{current.state}' (valid: {', '.join(sorted(STATES))})"
                )
        elif head == "artifacts":
            in_artifacts = True
        elif head == "labels":
            in_artifacts = False
            raw_labels = tokens[1] if len(tokens) > 1 else ""
            current.labels = [v.strip() for v in raw_labels.split(",") if v.strip()]
        elif head == "groups":
            in_artifacts = False
        elif head == "-":
            if not in_artifacts:
                m.warnings.append(f"line {lineno}: list item outside an artifacts block")
            else:
                val = (tokens[1].strip() if len(tokens) > 1 else "").strip('"')
                if val:
                    current.artifacts.append((lineno, val))
                else:
                    m.errors.append(f"line {lineno}: empty artifacts entry")
        else:
            m.warnings.append(f"line {lineno}: unrecognized line '{stripped[:40]}'")

    return m


def repo_root(path):
    """Walk up from a .gsn file to the enclosing repo root (the dir holding .git).

    Artifact paths in the trees are repo-root-relative, so they must resolve the
    same way no matter which directory the linter is invoked from. Falls back to
    the file's own directory when no .git is found (e.g. a tree outside a repo).
    """
    d = os.path.dirname(os.path.abspath(path)) or os.getcwd()
    while True:
        if os.path.exists(os.path.join(d, ".git")):
            return d
        parent = os.path.dirname(d)
        if parent == d:
            return os.path.dirname(os.path.abspath(path)) or os.getcwd()
        d = parent


def check_artifacts(m, n, root):
    """An artifact path that resolves to nothing is a dangling evidence pointer.

    Hard error under `solution`: a solution asserts the evidence exists, so a path
    that does not resolve makes the claim unfalsifiable while still reading as
    settled. Warning elsewhere — a context/assumption may legitimately point at a
    document that is planned but not yet written.
    """
    where = f"line {n.line} ({n.ntype} {n.ident or '?'})"
    for lineno, rel in n.artifacts:
        if URL_RE.match(rel):
            continue
        if os.path.exists(os.path.join(root, rel)):
            continue
        msg = f"{where}: artifact does not exist: '{rel}' (line {lineno}, resolved against {root})"
        if n.ntype == "solution":
            m.errors.append(msg)
        else:
            m.warnings.append(msg)


def check_goal_support(m, n):
    """A goal's support cardinality must be non-zero or explicitly declared.

    Zero support is invisible to any check that inspects the children a goal has:
    there is no node carrying a wrong value, only an absence. So the zero itself is
    the thing tested, and a declared zero must say *which* zero it is (see module
    docstring: exploring vs unexplored).
    """
    where = f"line {n.line} ({n.ntype} {n.ident or '?'})"
    strategies = n.count_kids("strategy")
    solutions = n.count_kids("solution")
    subgoals = n.count_kids("goal")
    supported = strategies or solutions or subgoals
    declared = n.support_labels()

    if len(declared) > 1:
        m.errors.append(f"{where}: {len(declared)} support labels ({', '.join(declared)}); declare exactly one")
    elif supported and declared:
        m.errors.append(
            f"{where}: labelled '{declared[0]}' but is supported "
            f"({strategies} strategy / {solutions} solution / {subgoals} sub-goal); "
            "a support label declares an absence and must be removed once support exists"
        )
    elif not supported and {STAGE_TRIAL, OWNER_TRIAL} <= set(n.labels):
        pass  # the wait itself is the declared zero: a dated trial, nothing to show yet (ADR-212)
    elif not supported and not declared:
        m.errors.append(
            f"{where}: unsupported goal — 0 strategy, 0 solution, 0 sub-goal. "
            "Add support, or declare the zero with 'labels support-exploring' "
            "(a child assumption names the check that would settle it) or "
            "'labels support-unexplored' (nothing named yet)"
        )
    elif declared == ["support-exploring"] and not n.count_kids("assumption"):
        m.errors.append(
            f"{where}: labelled 'support-exploring' but no assumption child names the "
            "planned check — that is 'support-unexplored' wearing a costume"
        )

    if subgoals and not strategies:
        m.advisory.append(
            f"{where}: decomposes into {subgoals} sub-goal(s) with no strategy naming the argument "
            "(GSN permits goal→goal; the justification chain Goal ← Strategy ← Evidence does not)"
        )


def lint(m, path=None):
    root = repo_root(path) if path else os.getcwd()
    seen_uuids = {}
    seen_idents = {}
    for n in m.nodes:
        where = f"line {n.line} ({n.ntype} {n.ident or '?'})"
        if not n.uuid:
            m.errors.append(f"{where}: missing uuid")
        elif not UUID_RE.match(n.uuid):
            m.errors.append(f"{where}: malformed uuid '{n.uuid}'")
        elif n.uuid in seen_uuids:
            m.errors.append(f"{where}: duplicate uuid (also on line {seen_uuids[n.uuid]})")
        else:
            seen_uuids[n.uuid] = n.line
        if not n.summary:
            m.errors.append(f"{where}: missing summary")
        if n.ident:
            if n.ident in seen_idents:
                m.errors.append(f"{where}: duplicate identifier (also on line {seen_idents[n.ident]})")
            else:
                seen_idents[n.ident] = n.line

        for label in n.labels:
            if label in SUPPORT_LABELS and n.ntype != "goal":
                m.errors.append(f"{where}: support label '{label}' is only meaningful on a goal")
        for wait in OWNER_WAITS:
            if wait not in n.labels:
                continue
            if n.ntype != "goal":
                m.errors.append(f"{where}: '{wait}' is only meaningful on a goal")
            elif not any(c.ntype in ("assumption", "context") and EXPIRY_DATE_RE.search(c.summary)
                         for c in n.children):
                m.errors.append(
                    f"{where}: '{wait}' needs a child assumption or context saying what the owner "
                    "is to decide or try and when to ask again ('満期=DATE:YYYY-MM-DD') — "
                    "a wait without a date is never asked again"
                )

        check_artifacts(m, n, root)

        # structural sanity
        if n.ntype in ("solution", "context", "assumption", "justification") and n.children:
            kinds = ", ".join(c.ntype for c in n.children)
            m.warnings.append(f"{where}: {n.ntype} nodes are normally leaves but has children ({kinds})")
        if n.ntype == "strategy":
            goal_kids = [c for c in n.children if c.ntype == "goal"]
            if not goal_kids:
                m.advisory.append(f"{where}: strategy has no sub-goals")
            # A fixed strategy's fan-out is set by its source (the ADR's stages, decisions,
            # open deferrals), not chosen by the writer — warning on it would only teach
            # readers to skip warnings.
            elif n.summary not in FIXED_STRATEGIES and not (2 <= len(goal_kids) <= 7):
                m.advisory.append(f"{where}: strategy fans out to {len(goal_kids)} goals (recommended 2–7)")
        if n.ntype == "goal":
            check_goal_support(m, n)

    if not m.namespace:
        m.warnings.append("file has no 'GOALS <namespace>' header")
    root_goals = [r for r in m.roots if r.ntype == "goal"]
    if m.nodes and not root_goals:
        m.errors.append("no top-level goal found")
    if len(root_goals) > 1:
        m.advisory.append(f"{len(root_goals)} top-level goals; single-rooted trees are easier to review")

    top_labels = root_goals[0].labels if root_goals else []
    if root_goals:
        w0 = f"line {root_goals[0].line} ({root_goals[0].ident})"
        copied = sorted(set(top_labels) & STATUS_LABELS)
        if copied:
            m.errors.append(
                f"{w0}: top goal copies the ADR's status as a label ({', '.join(copied)}) — "
                "the Status is read from the ADR and the top state is derived from it (ADR-187 D1)"
            )
        if "frozen" in top_labels and "schema-adr" in top_labels:
            m.errors.append(
                f"{w0}: 'frozen' and 'schema-adr' exclude each other — a tree moved into the schema "
                "is no longer frozen; drop 'frozen'"
            )

    check_schema(m, root)

    d = depth(m)
    if d and not (3 <= d <= 5):
        m.advisory.append(f"goal-tree depth is {d} goal level(s) (recommended 3–5)")
    if not ({"schema-adr", "frozen"} & set(top_labels)):
        m.warnings.extend(m.advisory)
    return m



# --------------------------------------------------------------------------
# schema-adr — the fixed skeleton of an ADR tree (references/adr-tree-schema.md).
# Only trees whose top goal carries `schema-adr` are checked, so old trees migrate
# when they are touched. Granularity is tied to reviewed sources: the profit term,
# the ADR's stages, its Decision section and its 残し section.
# --------------------------------------------------------------------------

S_ROOT = "確かめ方・一般性・折り合いで論じる"
S_STAGE = "段ごとに論じる"
S_DECISION = "決定ごとに論じる"
S_SPLIT = "論理と計算機に分けて論じる"
S_TRADEOFF = "残しと崩れごとに論じる"
FIXED_STRATEGIES = {S_ROOT, S_STAGE, S_DECISION, S_SPLIT, S_TRADEOFF}
PILLARS = ("pillar-probe", "pillar-general", "pillar-tradeoff")
GOAL_SUMMARY_MAX = 100
DECISION_RE = re.compile(r"^\s*(?:[-*]\s*\*\*|#{2,4}\s*)D(\d+)\b")
LEDGER = "docs/DEFERRAL_LEDGER.md"
# A trade-off goal is in exactly one of four states (ADR-177 D3, ADR-187 D3):
#   def-NNN         open — the ledger has the row, ticketed to this ADR
#   accepted-break  closed — the generality stays given up; an assumption says what reopens it
#   owner-decision  waiting — the owner has not answered which of the two above
#   owner-trial     waiting — only the owner's real use can tell; a dated child says what to try
TRADEOFF_STATES = ("def-", "accepted-break", "owner-decision", "owner-trial")
ESTIMATE_RE = re.compile(r"見積\s*(?!記録なし)\S")
# ADR-212: a term about what a person does (finding it, being able to work it) moves only when
# a person uses the thing. From this ADR on, such a tree carries a stage the owner tries.
# Earlier trees are not rewritten (the owner's choice, 2026-12-26), so the number is the line.
HUMAN_TERMS = ("term-p-reach", "term-p-operate")
HUMAN_TRIAL_FROM_ADR = 212
STAGE_TRIAL = "stage-trial"
TRIAL_RECORD = "試用:"
TRIAL_FIELDS = ("端末", "感想", "直した点", "迷った箇所")


def adr_decisions(path):
    """{'Dn', ...} numbered in the ADR's Decision section."""
    decisions, section = set(), ""
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("## "):
                section = line[3:].strip()
                continue
            if section.startswith("Decision"):
                mm = DECISION_RE.match(line)
                if mm:
                    decisions.add(f"D{mm.group(1)}")
    return decisions


def open_deferrals(root, adr_number):
    """{'NNN', ...}: ledger rows still open and ticketed to this ADR, or None without a ledger.

    The ledger, not the ADR's 残し section, is the source: the ADR body is written once,
    while the ledger deletes a row the day it is settled (DEFERRAL_LEDGER 更新規則). Reading
    the frozen section kept settled deferrals in the tree forever.
    """
    path = os.path.join(root, LEDGER)
    if not os.path.isfile(path):
        return None
    rows = set()
    with open(path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line.startswith("| DEF-"):
                continue
            cells = [c.strip() for c in line.split("|")]
            if len(cells) > 4 and cells[4] == f"ADR-{adr_number}":
                rows.add(cells[1][len("DEF-"):])
    return rows


def _label(n, prefix):
    return [l for l in n.labels if l.startswith(prefix)]


def _goals_under(n, strategy_text, m, where):
    """The goals under n's single strategy, after checking its wording."""
    strats = [c for c in n.children if c.ntype == "strategy"]
    if len(strats) != 1 or strats[0].summary != strategy_text:
        got = " / ".join(s.summary for s in strats) or "(none)"
        m.errors.append(f"{where}: needs exactly one strategy '{strategy_text}' (got: {got})")
        return [c for s in strats for c in s.children if c.ntype == "goal"]
    return [c for c in strats[0].children if c.ntype == "goal"]


def _decision_goals(goals, m, where):
    found = {}
    for g in goals:
        ids = [l[len("decision-"):] for l in _label(g, "decision-")]
        gw = f"line {g.line} ({g.ident})"
        if len(ids) != 1:
            m.errors.append(f"{gw}: a decision goal carries exactly one 'decision-Dn' label")
            continue
        found[ids[0]] = g
        forms = [c for c in g.children if c.ntype == "context" and c.summary.startswith("一般形:")]
        if not forms:
            m.errors.append(f"{gw}: needs a context starting '一般形:' (the general design it mirrors)")
        if "not-homomorphic" in g.labels and not any("崩れ:" in c.summary for c in forms):
            m.errors.append(f"{gw}: labelled not-homomorphic but its 一般形 context names no '崩れ:'")
        # '却下:' is optional (ADR-187 D4): the options given up and why are the ADR's
        # to say. The tree keeps what only the tree has — the general form and its break.
    return found


def _leaf_tier(goals, m):
    """Stage, decision and trade-off goals are the skeleton's last goal tier.

    The skeleton fixes depth and fan-out, which is why schema-adr trees get no shape advice
    (ADR-187 D5). That holds only if nothing grows below this tier: a sub-goal or strategy
    here would be a new decomposition axis outside the fixed five (rule 2).
    """
    for g in goals:
        grown = [c for c in g.children if c.ntype in ("goal", "strategy")]
        if grown:
            m.errors.append(
                f"line {g.line} ({g.ident}): stage / decision / trade-off goals are the last goal tier — "
                f"{len(grown)} {'/'.join(sorted({c.ntype for c in grown}))} below it adds an axis the "
                "schema does not have; support it with solution / context / assumption, or cut the ADR differently"
            )


def _missing_trial_fields(summary):
    """The record's fields that are absent or empty. 'なし' is an answer; a blank is not."""
    return [f for f in TRIAL_FIELDS if not re.search(rf"{f}:\s*[^\s/]", summary)]


def _check_human_trial(stages, probe, m):
    """A tree that claims a person's behaviour changed shows a person using it (ADR-212)."""
    pw = f"line {probe.line} ({probe.ident})"
    trials = [s for s in stages if STAGE_TRIAL in s.labels]
    if not trials:
        m.errors.append(
            f"{pw}: a tree that raises {' / '.join(HUMAN_TERMS)} needs a '{STAGE_TRIAL}' stage — "
            f"the owner's trial ('{OWNER_TRIAL}' with a date until it is tried)"
        )
    for s in trials:
        if OWNER_TRIAL not in s.labels and not _kid(s, "solution", TRIAL_RECORD):
            m.errors.append(
                f"line {s.line} ({s.ident}): '{STAGE_TRIAL}' is either waiting ('{OWNER_TRIAL}') or has a "
                f"solution starting '{TRIAL_RECORD}' with what the owner found"
            )
    for s in stages:
        for c in s.children:
            if c.ntype == "solution" and any(p.startswith("e2e/") for _, p in c.artifacts):
                m.errors.append(
                    f"line {c.line} ({c.ident}): e2e shows the decision was built as decided, not that a "
                    "person can use it — cite it under the decision-Dn goal it checks (ADR-212 D2)"
                )


def check_schema(m, root):
    top = [r for r in m.roots if r.ntype == "goal"]
    if not top or "schema-adr" not in top[0].labels:
        return
    g0 = top[0]
    w0 = f"line {g0.line} ({g0.ident})"
    terms = _label(g0, "term-")
    if len(terms) != 1:
        m.errors.append(f"{w0}: schema-adr top goal carries exactly one term-* label (got {len(terms)})")
    adrs = [p for _, p in g0.artifacts if re.search(r"docs/adr/ADR-\d+.*\.md$", p)]
    decisions_in_adr, open_defs, adr_number = None, None, None
    if not adrs:
        m.errors.append(f"{w0}: schema-adr top goal lists its ADR (docs/adr/ADR-*.md) under artifacts")
    else:
        if os.path.isfile(os.path.join(root, adrs[0])):
            decisions_in_adr = adr_decisions(os.path.join(root, adrs[0]))
        number = re.search(r"ADR-(\d+)", adrs[0]).group(1)
        adr_number = int(number)
        open_defs = open_deferrals(root, number)
        if open_defs is None:
            m.errors.append(f"{w0}: {LEDGER} not found — open deferrals cannot be matched")
    legacy_estimate = "estimate-predates-schema" in g0.labels

    for n in m.nodes:
        if n.ntype == "strategy" and n.summary not in FIXED_STRATEGIES:
            m.errors.append(f"line {n.line} ({n.ident}): strategy wording is not one of the fixed five")
        if n.ntype == "goal" and len(n.summary) > GOAL_SUMMARY_MAX:
            m.errors.append(
                f"line {n.line} ({n.ident}): goal summary is {len(n.summary)} chars "
                f"(max {GOAL_SUMMARY_MAX}; one claim, no history)"
            )

    pillars = _goals_under(g0, S_ROOT, m, w0)
    by_role = {}
    for p in pillars:
        roles = [l for l in p.labels if l in PILLARS]
        if len(roles) == 1:
            by_role[roles[0]] = p
    if sorted(by_role) != sorted(PILLARS) or len(pillars) != 3:
        m.errors.append(f"{w0}: needs exactly three goals labelled {', '.join(PILLARS)}")
        return

    # G1 — stages, each with its cost
    probe = by_role["pillar-probe"]
    stages = _goals_under(probe, S_STAGE, m, f"line {probe.line} ({probe.ident})")
    if not stages:
        m.errors.append(f"line {probe.line} ({probe.ident}): needs at least one stage-* goal")
    for s in stages:
        if not _label(s, "stage-"):
            m.errors.append(f"line {s.line} ({s.ident}): a goal under pillar-probe carries a stage-* label")
        costs = [c.summary for c in s.children if c.ntype in ("solution", "context") and c.summary.startswith("工数:")]
        if not costs:
            m.errors.append(f"line {s.line} ({s.ident}): needs a solution or context starting '工数:'")
        elif not legacy_estimate and not any(ESTIMATE_RE.search(t) for t in costs):
            m.errors.append(
                f"line {s.line} ({s.ident}): '工数:' needs an estimate ('見積 …', not '記録なし') — "
                "only trees moved from before the schema may carry estimate-predates-schema"
            )

        for c in s.children:
            if c.ntype == "solution" and c.summary.startswith(TRIAL_RECORD):
                missing = _missing_trial_fields(c.summary)
                if missing:
                    m.errors.append(
                        f"line {c.line} ({c.ident}): trial record lacks {', '.join(missing)} "
                        "(write 'なし' when there was none)"
                    )
    if set(terms) & set(HUMAN_TERMS) and adr_number is not None and adr_number >= HUMAN_TRIAL_FROM_ADR:
        _check_human_trial(stages, probe, m)

    _leaf_tier(stages, m)

    # G2 — decisions (flat, or split into logic and machine)
    gen = by_role["pillar-general"]
    gw = f"line {gen.line} ({gen.ident})"
    computational = "computational" in g0.labels
    if computational:
        layers = _goals_under(gen, S_SPLIT, m, gw)
        logic = [g for g in layers if "layer-logic" in g.labels]
        machine = [g for g in layers if "layer-machine" in g.labels]
        if len(logic) != 1 or len(machine) != 1 or len(layers) != 2:
            m.errors.append(f"{gw}: computational trees split into one layer-logic and one layer-machine goal")
            return
        lg, mg = logic[0], machine[0]
        decided = _decision_goals(_goals_under(lg, S_DECISION, m, f"line {lg.line} ({lg.ident})"), m, gw)
        refined = _decision_goals(_goals_under(mg, S_DECISION, m, f"line {mg.line} ({mg.ident})"), m, gw)
        for d, g in refined.items():
            if d not in decided:
                m.errors.append(f"line {g.line} ({g.ident}): machine goal {d} refines no logic goal of the same decision")
        everything = list(decided.items()) + list(refined.items())
    else:
        decided = _decision_goals(_goals_under(gen, S_DECISION, m, gw), m, gw)
        everything = list(decided.items())
    if decisions_in_adr is not None and set(decided) != decisions_in_adr:
        missing = sorted(decisions_in_adr - set(decided), key=lambda x: int(x[1:]))
        extra = sorted(set(decided) - decisions_in_adr, key=lambda x: int(x[1:]))
        m.errors.append(
            f"{gw}: decision goals must match the ADR's Decision section 1:1 "
            f"(missing {missing or '-'}, not in ADR {extra or '-'})"
        )

    _leaf_tier([g for _, g in everything], m)

    # G3 — open deferrals match the ledger both ways; every break has a closed state
    trade = by_role["pillar-tradeoff"]
    tw = f"line {trade.line} ({trade.ident})"
    tgoals = _goals_under(trade, S_TRADEOFF, m, tw)
    _leaf_tier(tgoals, m)
    tlabels = {l for g in tgoals for l in g.labels}
    breaks = {d for d, g in everything if "not-homomorphic" in g.labels}
    for g in tgoals:
        gw = f"line {g.line} ({g.ident})"
        defs, froms = _label(g, "def-"), _label(g, "from-D")
        states = [s for s in TRADEOFF_STATES if (_label(g, s) if s.endswith("-") else s in g.labels)]
        if len(states) != 1 or len(defs) > 1 or len(froms) > 1:
            m.errors.append(
                f"{gw}: a trade-off goal is in exactly one state — def-NNN (open), "
                "accepted-break (closed), owner-decision or owner-trial (waiting)"
            )
            continue
        if "accepted-break" in g.labels:
            if not froms:
                m.errors.append(f"{gw}: accepted-break names the break it accepts (from-Dn)")
            if not any(c.ntype == "assumption" for c in g.children):
                m.errors.append(f"{gw}: accepted-break needs an assumption saying what would reopen it")
        if "owner-trial" in g.labels and not froms:
            m.errors.append(f"{gw}: owner-trial on a trade-off names the break it tries (from-Dn)")
        for f in froms:
            if f[len("from-"):] not in breaks:
                m.errors.append(f"{gw}: {f} names a decision that is not labelled not-homomorphic")
        if defs and open_defs is not None and defs[0][len("def-"):] not in open_defs:
            m.errors.append(
                f"{gw}: DEF-{defs[0][len('def-'):]} is not an open ledger row ticketed to this ADR — "
                "settled: remove the goal (git and the ADR keep the history), or relabel it "
                "accepted-break if the break stays"
            )
    for d in sorted(breaks, key=lambda x: int(x[1:])):
        if f"from-{d}" not in tlabels:
            m.errors.append(f"{tw}: break in {d} has no trade-off goal labelled from-{d}")
    if open_defs is not None:
        for num in sorted(open_defs):
            if f"def-{num}" not in tlabels:
                m.errors.append(f"{tw}: DEF-{num} is open in the ledger (ticket = this ADR) but has no def-{num} goal")


def depth(m):
    """Depth measured in goal levels (strategies/contexts don't add depth)."""
    def rec(n):
        below = max((rec(c) for c in n.children), default=0)
        return below + (1 if n.ntype == "goal" else 0)
    return max((rec(r) for r in m.roots), default=0)


def cmd_lint(args):
    worst = 0
    for path in args.files:
        m = lint(parse(path), path)
        for e in m.errors:
            print(f"ERROR   [{path}] {e}")
        for w in m.warnings:
            print(f"WARNING [{path}] {w}")
        print(f"{path}: {len(m.nodes)} entities, {len(m.errors)} error(s), {len(m.warnings)} warning(s)\n")
        if m.errors:
            worst = 1
    return worst



def _dnum(g):
    ids = _label(g, "decision-D")
    return int(ids[0][len("decision-D"):]) if ids else 0


def _kid(g, ntype, prefix):
    return [c.summary for c in g.children if c.ntype == ntype and c.summary.startswith(prefix)]


def _goals_of(n):
    return [c for s in n.children if s.ntype == "strategy" for c in s.children if c.ntype == "goal"]


def _expiry_of(n):
    for c in n.children:
        if c.ntype in ("assumption", "context"):
            mm = re.search(r"満期=DATE:(\d{4}-\d{2}-\d{2})", c.summary)
            if mm:
                return mm.group(1)
    return None


def owner_waits(files, today=None):
    """Every goal waiting on the owner, across trees, as plain records (ADR-187 D3)."""
    today = today or date.today().isoformat()
    items = []
    for path in files:
        m = parse(path)
        for n in m.nodes:
            if n.ntype != "goal":
                continue
            for wait in OWNER_WAITS:
                if wait in n.labels:
                    due = _expiry_of(n)
                    items.append({
                        "kind": wait, "file": os.path.basename(path), "ident": n.ident,
                        "summary": n.summary, "due": due, "overdue": bool(due) and due <= today,
                    })
    items.sort(key=lambda i: (i["due"] or "9999", i["file"], i["ident"]))
    return items


def render_owner_waits(items):
    """The digest the owner reads — the one renderer for `review --open` and the daily issue."""
    decisions = [i for i in items if i["kind"] == "owner-decision"]
    trials = [i for i in items if i["kind"] == OWNER_TRIAL]
    overdue = [i for i in items if i["overdue"]]
    out = [f"# 当事者を待っている枝 — 判断 {len(decisions)} 件 · 実利用 {len(trials)} 件"
           + (f" (うち満期切れ {len(overdue)} 件)" if overdue else ""), ""]

    def line(i):
        # A date never fails the gate (the same commit would turn red tomorrow and stop an
        # unrelated PR), so this list is where an overdue wait is told.
        mark = "⚠ 満期切れ" if i["overdue"] else "満期"
        return f"- {mark} {i['due'] or '未記入'} — {i['summary']} — `{i['file']}` ({i['ident']})"

    out.append("## 判断待ち (owner-decision) — 残しにするか受け入れるかを決める")
    out += [line(i) for i in decisions] or ["- なし"]
    out += ["", "## 実利用待ち (owner-trial) — 使ってみて、結果を木に書く"]
    out += [line(i) for i in trials] or ["- なし"]
    return "\n".join(out) + "\n"


def cmd_review_open(files, output, as_json=False, today=None):
    """Every goal waiting on the owner, across trees (ADR-187 D3).

    The two waits are what only the owner can close: a decision (owner-decision) and a
    trial in real use (owner-trial). Read in one list so they reach the owner instead of
    staying in trees nobody but Claude and CI opens.
    """
    today = today or date.today().isoformat()
    items = owner_waits(files, today)
    if as_json:
        import json
        text = json.dumps({"today": today, "markdown": render_owner_waits(items), "items": items},
                          ensure_ascii=False, indent=2) + "\n"
    else:
        text = render_owner_waits(items)
    if output:
        with open(output, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        print(text, end="")
    return 0


def cmd_review(args):
    """Render a schema-adr tree in the fixed reading order for the owner."""
    if args.open:
        return cmd_review_open(args.files, args.output, args.json, args.today)
    if len(args.files) != 1:
        print("review takes one tree (or --open with any number of trees)", file=sys.stderr)
        return 1
    args.file = args.files[0]
    m = lint(parse(args.file), args.file)
    top = [r for r in m.roots if r.ntype == "goal"]
    if not top or "schema-adr" not in top[0].labels:
        print(f"{args.file}: not a schema-adr tree (see references/adr-tree-schema.md)")
        return 1
    g0 = top[0]
    out = [f"# {g0.summary}", ""]
    pil = {l: p for p in _goals_of(g0) for l in p.labels if l in PILLARS}
    trade = _goals_of(pil["pillar-tradeoff"]) if "pillar-tradeoff" in pil else []
    open_ = [t for t in trade if _label(t, "def-")]
    waiting_t = [t for t in trade if "owner-decision" in t.labels]
    accepted = [t for t in trade if "accepted-break" in t.labels]
    closed = "閉じている" if not open_ and not waiting_t else f"残し {len(open_)} · 判断待ち {len(waiting_t)}"
    out.append(
        f"項 `{', '.join(_label(g0, 'term-'))}` · 変更 `{', '.join(_label(g0, 'change-'))}` · "
        f"state {g0.state or '-'} · {closed}"
    )
    if m.errors:
        out.append(f"\n> lint が {len(m.errors)} 件の型違反を報告している — `gsn_tool.py lint` で確認すること")
    waiting = [n for n in m.nodes if "owner-decision" in n.labels]
    out += ["", "## 判断待ち"]
    out += [f"- {n.summary}" for n in waiting] or ["- なし"]
    trials = [n for n in m.nodes if OWNER_TRIAL in n.labels]
    if trials:
        out += ["", "## 実利用待ち"]
        out += [f"- 満期 {_expiry_of(n) or '未記入'} — {n.summary}" for n in trials]
    now = _kid(g0, "context", "現状:")
    if now:
        out += ["", "## 現状"] + [f"- {t[len('現状:'):].strip()}" for t in now]
    if "pillar-probe" in pil:
        out += ["", "## 確かめ方 — 結論までの投資"]
        for s in _goals_of(pil["pillar-probe"]):
            out.append(f"- **{s.summary}**")
            out += [f"  - {t}" for t in _kid(s, "solution", "工数:") + _kid(s, "context", "工数:")]
            out += [f"  - {t}" for t in _kid(s, "solution", TRIAL_RECORD)]

    def decision_lines(goals, heading):
        lines = [heading] if heading else []
        for g in sorted(goals, key=_dnum):
            mark = " ⚠ 崩れ" if "not-homomorphic" in g.labels else ""
            lines.append(f"- **D{_dnum(g)}**{mark} — {g.summary}")
            lines += [f"  - {t}" for t in _kid(g, "context", "一般形:")]
            lines += [f"  - {t}" for t in _kid(g, "justification", "却下:")]
        return lines

    if "pillar-general" in pil:
        out += ["", "## 一般性 — 決定と一般形"]
        layers = _goals_of(pil["pillar-general"])
        logic = [l for l in layers if "layer-logic" in l.labels]
        machine = [l for l in layers if "layer-machine" in l.labels]
        if logic and machine:
            out += decision_lines(_goals_of(logic[0]), "### 論理 — 何を計算するか")
            out += [""] + decision_lines(_goals_of(machine[0]), "### 計算機 — どう計算するか")
        else:
            out += decision_lines(layers, None)

    def tradeoff_lines(goals, heading):
        lines = ["", heading]
        for t in goals:
            tags = ", ".join(_label(t, "def-") + _label(t, "from-D"))
            lines.append(f"- **{t.summary}** ({tags})")
            lines += [f"  - 仮説: {c.summary.removeprefix('反証されうる仮説:').strip()}" for c in t.children if c.ntype == "assumption"]
        return lines + ([] if goals else ["- なし"])

    if "pillar-tradeoff" in pil:
        # Fixed slots: the three states always show, so an empty one reads as "none", not as missing.
        out += ["", "## 折り合い — 捨てたものと戻す費用"]
        out += tradeoff_lines(open_, "### 残し — 登録簿に行があり、満期で戻す")
        out += tradeoff_lines(waiting_t, "### 判断待ち — 残しにするか受け入れるか")
        out += tradeoff_lines(accepted, "### 受け入れた崩れ — 戻さない。仮説が反証されたら開け直す")
        general = [c for c in pil["pillar-tradeoff"].children if c.ntype == "assumption"]
        if general:
            out += ["", "### 木全体の仮説"]
            out += [f"- {c.summary.removeprefix('反証されうる仮説:').strip()}" for c in general]
    text = "\n".join(out) + "\n"
    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        print(text, end="")
    return 0


def cmd_uuid(args):
    for _ in range(args.count):
        print(uuidlib.uuid4())
    return 0


def esc(s):
    return s.replace('"', "'")


def cmd_mermaid(args):
    m = parse(args.file)
    if m.errors:
        for e in m.errors:
            print(f"ERROR   {e}", file=sys.stderr)
        print("fix parse errors before generating a diagram", file=sys.stderr)
        return 1
    out = ["flowchart TB"]
    for n in m.nodes:
        o, c = MERMAID_SHAPE[n.ntype]
        label = n.summary or n.ident
        if len(label) > 70:
            label = label[:67] + "…"
        out.append(f'    {n.ident}{o}"{esc(n.ident)}: {esc(label)}"{c}')
    out.append("")
    for n in m.nodes:
        for ch in n.children:
            arrow = "-.->" if ch.ntype in ("context", "assumption", "justification") else "-->"
            out.append(f"    {n.ident} {arrow} {ch.ident}")
    text = "\n".join(out) + "\n"
    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write("```mermaid\n" + text + "```\n")
        print(f"wrote {args.output}")
    else:
        print(text)
    return 0


def cmd_stats(args):
    rc = 0
    for path in args.files:
        m = parse(path)
        if m.errors:
            for e in m.errors:
                print(f"ERROR   [{path}] {e}", file=sys.stderr)
            rc = 1
            continue
        counts = {}
        for n in m.nodes:
            counts[n.ntype] = counts.get(n.ntype, 0) + 1
        goals = [n for n in m.nodes if n.ntype == "goal"]
        tbd = [n for n in goals if n.state == "ToBeDeveloped"]
        stale = [n for n in goals if n.state == "ToBeReviewed"]
        exploring = [n for n in goals if "support-exploring" in n.labels]
        unexplored = [n for n in goals if "support-unexplored" in n.labels]
        fanouts = [len([c for c in n.children if c.ntype == "goal"])
                   for n in m.nodes if n.ntype == "strategy"]
        print(f"== {path} ==")
        print(f"namespace : {m.namespace or '(none)'}")
        for t in ("goal", "strategy", "solution", "context", "assumption", "justification"):
            if counts.get(t):
                print(f"{t:10}: {counts[t]}")
        print(f"depth     : {depth(m)}")
        if fanouts:
            print(f"fan-out   : min {min(fanouts)} / max {max(fanouts)} goals per strategy")
        if goals:
            pct = 100.0 * len(tbd) / len(goals)
            print(f"evidence debt: {len(tbd)}/{len(goals)} goals ToBeDeveloped ({pct:.0f}%)"
                  + (f", {len(stale)} stale (ToBeReviewed)" if stale else ""))
            # The split is the actionable half of the debt: exploring branches have a
            # named next check, unexplored ones only have an admission.
            print(f"unsupported  : {len(exploring)} exploring (check named) / "
                  f"{len(unexplored)} unexplored (nothing named)")
        print()
    return rc


# --------------------------------------------------------------------------
# selftest — the linter's own regression guard.
#
# A check that stops firing fails the same way the defect it guards does: in
# silence. These fixtures pin what each check reports, so a refactor that makes
# the support/artifact checks vacuous fails here rather than in a tree six
# months later.
# --------------------------------------------------------------------------

def _fixture(body):
    """Fill a fixture's `uuid <n>` placeholders with real UUIDs."""
    out = []
    for line in body.strip("\n").split("\n"):
        if line.strip().startswith("uuid "):
            out.append(line.split("uuid")[0] + "uuid " + str(uuidlib.uuid4()))
        else:
            out.append(line)
    return "\n".join(out) + "\n"


def _with_trial(labels, body, base=None):
    """The clean tree, moved to a human term, with a trial stage of the given labels and children."""
    stage = (f'                goal Trial\n                uuid x\n                summary "当事者がスマホで試す"\n'
             f"                labels {labels}\n"
             '                    context TrialCost\n                    uuid x\n'
             '                    summary "工数: 見積 当事者 5 分"\n' + body)
    return (base or _SCHEMA_CLEAN).replace("term-q", "term-p-reach").replace(
        "        goal G\n", stage + "        goal G\n", 1)


def _trial_record(summary, artifact=None):
    art = f'                    artifacts\n                    - "{artifact}"\n' if artifact else ""
    return ('                    solution Tried\n                    uuid x\n'
            f'                    summary "{summary}"\n' + art)


_TRIAL_WAIT = ('                    assumption Try\n                    uuid x\n'
               '                    summary "3D を引いて回す 満期=DATE:2027-01-31"\n')
_TRIAL_FULL = "試用: 端末: Android Brave / 感想: 良い / 直した点: なし / 迷った箇所: なし"

_SCHEMA_CLEAN = (
    'GOALS t\ngoal Root\nuuid x\nsummary "ADR-900 は q を上げる"\nlabels schema-adr, term-q\nartifacts\n- "docs/adr/ADR-900-t.md"\n    strategy S0\n    uuid x\n    summary "確かめ方・一般性・折り合いで論じる"\n        goal P\n        uuid x\n        summary "結論まで安く速く着く"\n        labels pillar-probe\n            strategy S1\n            uuid x\n            summary "段ごとに論じる"\n                goal St\n                uuid x\n                summary "段 a で何かが分かる"\n                labels stage-a\n                    solution C\n                    uuid x\n                    summary "工数: 見積 1 コミット / 実績 1 コミット"\n        goal G\n        uuid x\n        summary "設計は一般的な形と準同型"\n        labels pillar-general\n            strategy S2\n            uuid x\n            summary "決定ごとに論じる"\n                goal Da\n                uuid x\n                summary "D1 の性質"\n                labels decision-D1, not-homomorphic\n                    context Fa\n                    uuid x\n                    summary "一般形: 直和型。崩れ: 片側だけ"\n                    justification Ja\n                    uuid x\n                    summary "却下: 別案"\n                    solution Ea\n                    uuid x\n                    summary "ran it"\n                goal Db\n                uuid x\n                summary "D2 の性質"\n                labels decision-D2\n                    context Fb\n                    uuid x\n                    summary "一般形: 分割"\n                    justification Jb\n                    uuid x\n                    summary "却下: 別案"\n                    solution Eb\n                    uuid x\n                    summary "ran it"\n        goal T\n        uuid x\n        summary "折り合いが名指しされている"\n        labels pillar-tradeoff\n            strategy S3\n            uuid x\n            summary "残しと崩れごとに論じる"\n                goal Tr\n                uuid x\n                summary "片側の語を残した"\n                labels def-001, from-D1\n                    solution Er\n                    uuid x\n                    summary "ledger"\n'
)


SELFTESTS = [
    (
        "unsupported goal is an error",
        """
GOALS t
goal Root
uuid x
summary "root"
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal Bare
        uuid x
        summary "supported by nothing at all"
""",
        {"errors": ["unsupported goal — 0 strategy, 0 solution, 0 sub-goal"]},
    ),
    (
        "an assumption child alone does not count as support",
        """
GOALS t
goal Root
uuid x
summary "root"
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal Planned
        uuid x
        summary "b"
            assumption P
            uuid x
            summary "証拠予定: some test"
""",
        {"errors": ["unsupported goal"]},
    ),
    (
        "support-unexplored declares the zero and clears the error",
        """
GOALS t
goal Root
uuid x
summary "root"
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal Stub
        uuid x
        summary "nothing named yet"
        labels support-unexplored
""",
        {"clean": True},
    ),
    (
        "support-exploring requires an assumption naming the check",
        """
GOALS t
goal Root
uuid x
summary "root"
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal Claimed
        uuid x
        summary "claims to be in flight"
        labels support-exploring
""",
        {"errors": ["wearing a costume"]},
    ),
    (
        "support-exploring with a named check is clean",
        """
GOALS t
goal Root
uuid x
summary "root"
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal InFlight
        uuid x
        summary "in flight"
        labels support-exploring
            assumption P
            uuid x
            summary "証拠予定: pytest tests/test_x.py"
""",
        {"clean": True},
    ),
    (
        "a support label on a supported goal is a contradiction",
        """
GOALS t
goal Root
uuid x
summary "root"
labels support-unexplored
    strategy S
    uuid x
    summary "Argument by two branches"
        goal A
        uuid x
        summary "a"
            solution E
            uuid x
            summary "ran it"
        goal B
        uuid x
        summary "b"
            solution E2
            uuid x
            summary "ran it too"
""",
        {"errors": ["must be removed once support exists"]},
    ),
    (
        "missing solution artifact is an error",
        """
GOALS t
goal Root
uuid x
summary "root"
    solution E
    uuid x
    summary "ran it"
    artifacts
    - "evidence.txt"
    - "no/such/file.txt"
""",
        {"errors": ["artifact does not exist: 'no/such/file.txt'"],
         "absent": ["artifact does not exist: 'evidence.txt'"]},
    ),
    (
        "missing artifact under a non-solution node is a warning, not an error",
        """
GOALS t
goal Root
uuid x
summary "root"
    context C
    uuid x
    summary "planned doc"
    artifacts
    - "not/written/yet.md"

    solution E
    uuid x
    summary "ran it"
    artifacts
    - "evidence.txt"
""",
        {"clean": True, "warnings": ["artifact does not exist: 'not/written/yet.md'"]},
    ),
    (
        "URL artifacts are not resolved against the filesystem",
        """
GOALS t
goal Root
uuid x
summary "root"
    solution E
    uuid x
    summary "ran it"
    artifacts
    - "https://example.invalid/report"
""",
        {"clean": True},
    ),
    (
        "goal→goal decomposition without a strategy warns",
        """
GOALS t
goal Root
uuid x
summary "root"
    goal Sub
    uuid x
    summary "sub"
        solution E
        uuid x
        summary "ran it"
""",
        {"clean": True, "warnings": ["no strategy naming the argument"]},
    ),
    (
        'schema-adr: a tree in the fixed skeleton is clean',
        _SCHEMA_CLEAN,
        {'clean': True},
    ),
    (
        "schema-adr: decision goals must match the ADR's Decision section",
        'GOALS t\ngoal Root\nuuid x\nsummary "ADR-900 は q を上げる"\nlabels schema-adr, term-q\nartifacts\n- "docs/adr/ADR-900-t.md"\n    strategy S0\n    uuid x\n    summary "確かめ方・一般性・折り合いで論じる"\n        goal P\n        uuid x\n        summary "結論まで安く速く着く"\n        labels pillar-probe\n            strategy S1\n            uuid x\n            summary "段ごとに論じる"\n                goal St\n                uuid x\n                summary "段 a で何かが分かる"\n                labels stage-a\n                    solution C\n                    uuid x\n                    summary "工数: 見積 1 コミット / 実績 1 コミット"\n        goal G\n        uuid x\n        summary "設計は一般的な形と準同型"\n        labels pillar-general\n            strategy S2\n            uuid x\n            summary "決定ごとに論じる"\n                goal Da\n                uuid x\n                summary "D1 の性質"\n                labels decision-D1, not-homomorphic\n                    context Fa\n                    uuid x\n                    summary "一般形: 直和型。崩れ: 片側だけ"\n                    justification Ja\n                    uuid x\n                    summary "却下: 別案"\n                    solution Ea\n                    uuid x\n                    summary "ran it"\n\n        goal T\n        uuid x\n        summary "折り合いが名指しされている"\n        labels pillar-tradeoff\n            strategy S3\n            uuid x\n            summary "残しと崩れごとに論じる"\n                goal Tr\n                uuid x\n                summary "片側の語を残した"\n                labels def-001, from-D1\n                    solution Er\n                    uuid x\n                    summary "ledger"\n',
        {'errors': ["missing ['D2']"]},
    ),
    (
        'schema-adr: a break needs a from-Dn trade-off goal',
        'GOALS t\ngoal Root\nuuid x\nsummary "ADR-900 は q を上げる"\nlabels schema-adr, term-q\nartifacts\n- "docs/adr/ADR-900-t.md"\n    strategy S0\n    uuid x\n    summary "確かめ方・一般性・折り合いで論じる"\n        goal P\n        uuid x\n        summary "結論まで安く速く着く"\n        labels pillar-probe\n            strategy S1\n            uuid x\n            summary "段ごとに論じる"\n                goal St\n                uuid x\n                summary "段 a で何かが分かる"\n                labels stage-a\n                    solution C\n                    uuid x\n                    summary "工数: 見積 1 コミット / 実績 1 コミット"\n        goal G\n        uuid x\n        summary "設計は一般的な形と準同型"\n        labels pillar-general\n            strategy S2\n            uuid x\n            summary "決定ごとに論じる"\n                goal Da\n                uuid x\n                summary "D1 の性質"\n                labels decision-D1, not-homomorphic\n                    context Fa\n                    uuid x\n                    summary "一般形: 直和型。崩れ: 片側だけ"\n                    justification Ja\n                    uuid x\n                    summary "却下: 別案"\n                    solution Ea\n                    uuid x\n                    summary "ran it"\n                goal Db\n                uuid x\n                summary "D2 の性質"\n                labels decision-D2\n                    context Fb\n                    uuid x\n                    summary "一般形: 分割"\n                    justification Jb\n                    uuid x\n                    summary "却下: 別案"\n                    solution Eb\n                    uuid x\n                    summary "ran it"\n        goal T\n        uuid x\n        summary "折り合いが名指しされている"\n        labels pillar-tradeoff\n            strategy S3\n            uuid x\n            summary "残しと崩れごとに論じる"\n                goal Tr\n                uuid x\n                summary "片側の語を残した"\n                labels def-001, from-D9\n                    solution Er\n                    uuid x\n                    summary "ledger"\n',
        {'errors': ['no trade-off goal labelled from-D1']},
    ),
    (
        'schema-adr: a strategy outside the fixed five is an error',
        'GOALS t\ngoal Root\nuuid x\nsummary "ADR-900 は q を上げる"\nlabels schema-adr, term-q\nartifacts\n- "docs/adr/ADR-900-t.md"\n    strategy S0\n    uuid x\n    summary "確かめ方・一般性・折り合いで論じる"\n        goal P\n        uuid x\n        summary "結論まで安く速く着く"\n        labels pillar-probe\n            strategy S1\n            uuid x\n            summary "段ごとに論じる"\n                goal St\n                uuid x\n                summary "段 a で何かが分かる"\n                labels stage-a\n                    solution C\n                    uuid x\n                    summary "工数: 見積 1 コミット / 実績 1 コミット"\n        goal G\n        uuid x\n        summary "設計は一般的な形と準同型"\n        labels pillar-general\n            strategy S2\n            uuid x\n            summary "性質ごとに論じる"\n                goal Da\n                uuid x\n                summary "D1 の性質"\n                labels decision-D1, not-homomorphic\n                    context Fa\n                    uuid x\n                    summary "一般形: 直和型。崩れ: 片側だけ"\n                    justification Ja\n                    uuid x\n                    summary "却下: 別案"\n                    solution Ea\n                    uuid x\n                    summary "ran it"\n                goal Db\n                uuid x\n                summary "D2 の性質"\n                labels decision-D2\n                    context Fb\n                    uuid x\n                    summary "一般形: 分割"\n                    justification Jb\n                    uuid x\n                    summary "却下: 別案"\n                    solution Eb\n                    uuid x\n                    summary "ran it"\n        goal T\n        uuid x\n        summary "折り合いが名指しされている"\n        labels pillar-tradeoff\n            strategy S3\n            uuid x\n            summary "残しと崩れごとに論じる"\n                goal Tr\n                uuid x\n                summary "片側の語を残した"\n                labels def-001, from-D1\n                    solution Er\n                    uuid x\n                    summary "ledger"\n',
        {'errors': ['not one of the fixed five']},
    ),
    (
        "schema-adr: a settled deferral leaves the tree, an open one must be in it",
        _SCHEMA_CLEAN.replace("ADR-900-t.md", "ADR-901-t.md"),
        {"errors": ["DEF-001 is not an open ledger row ticketed to this ADR",
                    "DEF-003 is open in the ledger (ticket = this ADR) but has no def-003 goal"]},
    ),
    (
        "schema-adr: a stage cost without an estimate fails unless the tree predates the schema",
        _SCHEMA_CLEAN.replace("工数: 見積 1 コミット / 実績 1 コミット", "工数: 見積 記録なし / 実績 1 コミット"),
        {"errors": ["needs an estimate"]},
    ),
    (
        "schema-adr: a tree moved from before the schema may lack the estimate",
        _SCHEMA_CLEAN.replace("工数: 見積 1 コミット / 実績 1 コミット", "工数: 見積 記録なし / 実績 1 コミット")
        .replace("labels schema-adr, term-q", "labels schema-adr, estimate-predates-schema, term-q"),
        {"clean": True},
    ),
    (
        "schema-adr: an accepted break says what would reopen it",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels from-D1, accepted-break")
        .replace("    goal Tr", "    goal Tr", 1),
        {"errors": ["accepted-break needs an assumption", "DEF-001 is open in the ledger"]},
    ),
    (
        "schema-adr: a break the owner must try in real use waits as owner-trial (ADR-187 D3)",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels from-D1, owner-trial"),
        {"errors": ["DEF-001 is open in the ledger"], "absent": ["exactly one state", "names the break it tries"]},
    ),
    (
        "schema-adr: an owner-trial trade-off names its break",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels owner-trial"),
        {"errors": ["owner-trial on a trade-off names the break it tries"]},
    ),
    (
        "schema-adr: a trade-off goal holds one state only",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels def-001, from-D1, owner-decision"),
        {"errors": ["exactly one state"]},
    ),
    (
        "schema-adr: a decision without '却下:' is clean — the ADR keeps what was given up (ADR-187 D4)",
        _SCHEMA_CLEAN.replace('                    justification Ja\n                    uuid x\n                    summary "却下: 別案"\n', "")
        .replace('                    justification Jb\n                    uuid x\n                    summary "却下: 別案"\n', ""),
        {"clean": True},
    ),
    (
        "a frozen tree drops shape advice (depth, goal→goal) but keeps errors (ADR-187 D5)",
        """
GOALS t
goal Root
uuid x
summary "root"
labels frozen
    goal Sub
    uuid x
    summary "sub"
        solution E
        uuid x
        summary "ran it"
        artifacts
        - "no/such/file.txt"
""",
        {"errors": ["artifact does not exist"], "absent": ["no strategy naming", "goal-tree depth"]},
    ),
    (
        "schema-adr: a goal grown below a decision is an error — the skeleton fixes depth (ADR-187 D5)",
        _SCHEMA_CLEAN.replace(
            '                    solution Eb\n                    uuid x\n                    summary "ran it"\n',
            '                    goal Deeper\n                    uuid x\n                    summary "a deeper claim"\n'
            '                        solution Eb\n                        uuid x\n                        summary "ran it"\n'),
        {"errors": ["(Db): stage / decision / trade-off goals are the last goal tier"],
         "absent": ["goal-tree depth", "no strategy naming"]},
    ),
    (
        "schema-adr: a pillar decomposed goal→goal without its fixed strategy is an error, not shape advice",
        _SCHEMA_CLEAN.replace(
            '            strategy S2\n            uuid x\n            summary "決定ごとに論じる"\n', ""),
        {"errors": ["needs exactly one strategy '決定ごとに論じる'"], "absent": ["no strategy naming"]},
    ),
    (
        "schema-adr: a fixed strategy fanning out to one goal is not warned on — its source decides",
        _SCHEMA_CLEAN.replace("summary \"結論まで安く速く着く\"", "summary \"結論まで安く速く着く\""),
        {"clean": True, "absent": ["fans out"]},
    ),
    (
        "owner-decision needs a dated ask-again too (ADR-187 D3)",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels from-D1, owner-decision")
        .replace('                    summary "ledger"\n', '                    summary "ledger"\n'
                 '                    context Ask\n                    uuid x\n'
                 '                    summary "決める 満期=DATE:2027-01-31"\n'),
        {"errors": ["DEF-001 is open in the ledger"], "absent": ["'owner-decision' needs a child"]},
    ),
    (
        "owner-decision without a date is an error",
        _SCHEMA_CLEAN.replace("labels def-001, from-D1", "labels from-D1, owner-decision"),
        {"errors": ["(goal Tr): 'owner-decision' needs a child"]},
    ),
    (
        "schema-adr: a tree about what a person does needs the owner's trial stage (ADR-212 D1)",
        _SCHEMA_CLEAN.replace("term-q", "term-p-reach"),
        {"errors": ["needs a 'stage-trial' stage"]},
    ),
    (
        "schema-adr: a human-term tree from before ADR-212 is not asked for a trial",
        _SCHEMA_CLEAN.replace("term-q", "term-p-operate").replace("ADR-900-t.md", "ADR-211-t.md"),
        {"absent": ["stage-trial"]},
    ),
    (
        "schema-adr: a trial still waiting with a date is clean without a solution",
        _with_trial("stage-trial, owner-trial", _TRIAL_WAIT),
        {"clean": True},
    ),
    (
        "schema-adr: a waiting trial without a date is an error",
        _with_trial("stage-trial, owner-trial", ""),
        {"errors": ["(goal Trial): 'owner-trial' needs a child"]},
    ),
    (
        "schema-adr: a tried stage with the four fields is clean",
        _with_trial("stage-trial", _trial_record(_TRIAL_FULL)),
        {"clean": True},
    ),
    (
        "schema-adr: a trial stage neither waiting nor recorded is an error",
        _with_trial("stage-trial", _trial_record("ran it")),
        {"errors": ["is either waiting ('owner-trial') or has a solution starting '試用:'"]},
    ),
    (
        "schema-adr: a trial record names every field, and a blank is not an answer",
        _with_trial("stage-trial", _trial_record("試用: 端末: / 感想: 良い / 直した点: なし")),
        {"errors": ["trial record lacks 端末, 迷った箇所"]},
    ),
    (
        "schema-adr: e2e does not show that a person can use it (ADR-212 D2)",
        _with_trial("stage-trial", _trial_record(_TRIAL_FULL, "e2e/t.spec.js")),
        {"errors": ["(Tried): e2e shows the decision was built as decided"]},
    ),
    (
        "schema-adr: e2e under the decision it checks is clean",
        _with_trial("stage-trial, owner-trial", _TRIAL_WAIT).replace(
            '                    summary "ran it"\n',
            '                    summary "ran it"\n                    artifacts\n                    - "e2e/t.spec.js"\n', 1),
        {"clean": True},
    ),
    (
        "frozen and schema-adr exclude each other",
        _SCHEMA_CLEAN.replace("labels schema-adr, term-q", "labels schema-adr, frozen, term-q"),
        {"errors": ["'frozen' and 'schema-adr' exclude each other"]},
    ),
    (
        "the top goal does not copy the ADR's status as a label (ADR-187 D1)",
        _SCHEMA_CLEAN.replace("labels schema-adr, term-q", "labels schema-adr, proposed, term-q"),
        {"errors": ["copies the ADR's status as a label (proposed)"]},
    ),
    (
        "owner-trial needs a dated expiry (ADR-187 D3)",
        """
GOALS t
goal Root
uuid x
summary "root"
labels frozen
    strategy S
    uuid x
    summary "Argument by trial"
        goal Trial
        uuid x
        summary "the owner finds it readable"
        labels owner-trial
            solution E
            uuid x
            summary "ran it"
        goal Dated
        uuid x
        summary "the owner finds it fast"
        labels owner-trial
            solution E2
            uuid x
            summary "ran it"
            assumption A2
            uuid x
            summary "当事者がスマホで試す 満期=DATE:2027-01-31"
""",
        {"errors": ["line 9 (goal Trial): 'owner-trial' needs a child"], "absent": ["goal Dated"]},
    ),
    (
        "schema-adr: a fixed strategy's fan-out is set by its source, not warned on",
        _SCHEMA_CLEAN.replace("        goal T\n", "".join(
            f"                goal Dx{i}\n                uuid x\n                summary \"D{i} の性質\"\n"
            f"                labels decision-D{i}\n" for i in range(3, 10)) + "        goal T\n"),
        {"absent": ["fans out"]},
    ),
]


def cmd_selftest(args):
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        os.mkdir(os.path.join(tmp, ".git"))  # makes tmp the repo root for artifact resolution
        with open(os.path.join(tmp, "evidence.txt"), "w", encoding="utf-8") as f:
            f.write("output\n")
        os.makedirs(os.path.join(tmp, "docs", "adr"))
        os.mkdir(os.path.join(tmp, "e2e"))
        with open(os.path.join(tmp, "e2e", "t.spec.js"), "w", encoding="utf-8") as f:
            f.write("// spec\n")
        with open(os.path.join(tmp, "docs", "adr", "ADR-211-t.md"), "w", encoding="utf-8") as f:
            f.write("# 211\n\n## Decision\n\n- **D1 — a.**\n- **D2 — b.**\n")
        with open(os.path.join(tmp, "docs", "adr", "ADR-900-t.md"), "w", encoding="utf-8") as f:
            f.write("# 900\n\n## Decision\n\n- **D1 — a.**\n- **D2 — b.**\n")
        with open(os.path.join(tmp, "docs", "adr", "ADR-901-t.md"), "w", encoding="utf-8") as f:
            f.write("# 901\n\n## Decision\n\n- **D1 — a.**\n- **D2 — b.**\n")
        with open(os.path.join(tmp, "docs", "DEFERRAL_LEDGER.md"), "w", encoding="utf-8") as f:
            f.write("| id | 所在 | 満期 | ticket | lane |\n|---|---|---|---|---|\n"
                    "| DEF-001 | x | y | ADR-900 | app |\n| DEF-003 | x | y | ADR-901 | app |\n")
        for i, (name, body, expect) in enumerate(SELFTESTS):
            path = os.path.join(tmp, f"case{i}.gsn")
            with open(path, "w", encoding="utf-8") as f:
                f.write(_fixture(body))
            m = lint(parse(path), path)
            errs, warns = "\n".join(m.errors), "\n".join(m.warnings)
            for needle in expect.get("errors", []):
                if needle not in errs:
                    failures.append(f"{name}: expected error containing {needle!r}\n  got: {errs or '(none)'}")
            for needle in expect.get("warnings", []):
                if needle not in warns:
                    failures.append(f"{name}: expected warning containing {needle!r}\n  got: {warns or '(none)'}")
            for needle in expect.get("absent", []):
                if needle in errs or needle in warns:
                    failures.append(f"{name}: did not expect {needle!r} to be reported")
            if expect.get("clean") and m.errors:
                failures.append(f"{name}: expected no errors\n  got: {errs}")

    for f in failures:
        print(f"FAIL {f}")
    print(f"selftest: {len(SELFTESTS)} cases, {len(failures)} failure(s)")
    return 1 if failures else 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    pu = sub.add_parser("uuid", help="generate UUID v4 values")
    pu.add_argument("--count", type=int, default=1)
    pu.set_defaults(func=cmd_uuid)

    pl = sub.add_parser("lint", help="validate one or more .gsn files")
    pl.add_argument("files", nargs="+")
    pl.set_defaults(func=cmd_lint)

    pm = sub.add_parser("mermaid", help="convert a .gsn file to a Mermaid flowchart")
    pm.add_argument("file")
    pm.add_argument("-o", "--output", help="write to a markdown file instead of stdout")
    pm.set_defaults(func=cmd_mermaid)

    ps = sub.add_parser("stats", help="node counts, depth, fan-out, evidence debt (one or more files)")
    ps.add_argument("files", nargs="+")
    ps.set_defaults(func=cmd_stats)

    pr = sub.add_parser("review", help="render a schema-adr tree in the owner's fixed reading order "
                                      "(--open: every goal waiting on the owner, across trees)")
    pr.add_argument("files", nargs="+")
    pr.add_argument("--open", action="store_true",
                    help="list owner-decision / owner-trial goals across all given trees")
    pr.add_argument("--json", action="store_true",
                    help="with --open: emit {markdown, items} for the daily digest (scripts/gsn-owner-digest.mjs)")
    pr.add_argument("--today", help="with --open: YYYY-MM-DD to judge overdue against (default: today)")
    pr.add_argument("-o", "--output", help="write to a markdown file instead of stdout")
    pr.set_defaults(func=cmd_review)

    pt = sub.add_parser("selftest", help="run the linter against inline fixtures")
    pt.set_defaults(func=cmd_selftest)

    args = p.parse_args()
    sys.exit(args.func(args))


if __name__ == "__main__":
    main()
