"""Template-based parsing of HDFS console logs into a block x event count matrix.

This reproduces the feature construction of Xu et al. (2009, Sec. 4.2): every log line that
mentions a block identifier is mapped to a message type (event template) and counted in the
message group of that block. The 29 templates are the ones published with Loghub
(``HDFS.log_templates.csv``); the parser below is our own implementation.
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np

BLOCK_RE = re.compile(r"blk_-?\d+")


def template_to_regex(template: str) -> re.Pattern[str]:
    """Turn a Loghub template such as ``[*]Served block[*]to[*]`` into an anchored regex.

    ``[*]`` is a wildcard for the variable part; the constant parts are escaped literally.
    """
    parts = template.split("[*]")
    body = ".*?".join(re.escape(p) for p in parts)
    return re.compile("^" + body + ("" if template.endswith("[*]") else "$"), re.DOTALL)


@dataclass
class TemplateSet:
    ids: list[str]          # event ids in column order (E1..E29)
    patterns: list[re.Pattern[str]]
    order: list[int]        # indices tried from most to least specific

    @classmethod
    def from_pairs(cls, pairs: Iterable[tuple[str, str]]) -> TemplateSet:
        pairs = list(pairs)
        ids = [p[0] for p in pairs]
        patterns = [template_to_regex(p[1]) for p in pairs]
        # Most specific first: more constant characters means a stricter template.
        const_len = [len(p[1].replace("[*]", "")) for p in pairs]
        order = sorted(range(len(pairs)), key=lambda i: -const_len[i])
        return cls(ids, patterns, order)

    def match(self, content: str) -> int:
        """Return the column index of the template matching ``content`` or -1."""
        for i in self.order:
            if self.patterns[i].match(content):
                return i
        return -1


def split_line(line: str) -> str:
    """Return the free-text content of an HDFS log line.

    Format: ``date time pid level component: content``.
    """
    parts = line.rstrip("\n").split(" ", 5)
    return parts[5] if len(parts) == 6 else ""


@dataclass
class ParseResult:
    block_ids: list[str]            # in order of first appearance
    counts: np.ndarray              # (n_blocks, n_events) int32
    n_lines: int
    n_unmatched: int
    n_without_block: int
    n_multi_block: int


def parse_lines(lines: Iterable[str], templates: TemplateSet) -> ParseResult:
    """Build the event count matrix from raw lines (single pass, streaming)."""
    index: dict[str, int] = {}
    rows: list[np.ndarray] = []
    n_events = len(templates.ids)
    n_lines = n_unmatched = n_without_block = n_multi_block = 0
    for line in lines:
        n_lines += 1
        content = split_line(line)
        j = templates.match(content)
        if j < 0:
            n_unmatched += 1
            continue
        blocks = set(BLOCK_RE.findall(content))
        if not blocks:
            n_without_block += 1
            continue
        if len(blocks) > 1:
            n_multi_block += 1
        for b in blocks:
            i = index.get(b)
            if i is None:
                i = index[b] = len(rows)
                rows.append(np.zeros(n_events, dtype=np.int32))
            rows[i][j] += 1
    counts = np.vstack(rows) if rows else np.zeros((0, n_events), dtype=np.int32)
    return ParseResult(list(index), counts, n_lines, n_unmatched, n_without_block, n_multi_block)
