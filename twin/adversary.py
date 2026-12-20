"""Adversary twin, part 1: synthetic coding sessions (honest and scripted attacks) as common-schema events.

SANDBOX. This module is pure computation: it imports nothing that can reach a network or another process, and a
test runs it with sockets disabled. It produces *telemetry that resembles* attack classes TC-02 (in-editor paste),
TC-05 (answer reuse), TC-11 (humanised variants) and TC-12 (automation) on our own reference host's event schema.
It does not drive a browser, type into anything or produce working answers, so nothing here is a usable cheating
tool. Labels are returned beside the events, never inside them.

Honest behaviour is a generative statistical model (bursts of keystrokes separated by thinking pauses, deletions,
documentation look-ups and occasional copy-paste of the candidate's own code). Subgroups:
  standard, slow (slower typing, more pauses and corrections), fast_expert (fast, few corrections) and
  speech_to_text (dictation arrives as large composition inserts, an accessibility need).
All parameters are assumptions, not measurements; see docs/phase3/README.md.
"""
import numpy as np

from twin.schema import SCHEMA_VERSION

SUBGROUPS = {"standard": 0.60, "slow": 0.15, "fast_expert": 0.15, "speech_to_text": 0.10}
_GROUP = {   # key interval median (ms), log-sd across people, burst length mean, pause scale (s), delete prob
    "standard": (180, 0.25, 25, 6.0, 0.25),
    "slow": (320, 0.25, 15, 10.0, 0.35),
    "fast_expert": (110, 0.20, 45, 3.5, 0.12),
    "speech_to_text": (260, 0.30, 12, 8.0, 0.30),
}
VOCAB = 400
CLASSES = ("honest", "TC-02", "TC-05", "TC-12")
VARIANTS = {   # variants marked holdout_only are never generated for training (unseen-variant test, TC-11)
    "TC-02": {"whole": False, "chunked": False, "paste_edit": False, "retype": True},
    "TC-05": {"pasted": False, "typed": False, "heavy_edit": True},
    "TC-12": {"fixed": False, "jittered": False, "humanised": True},
}


class Item:
    """A synthetic coding item: three solution approaches (token sequences) and a leak bank of two solutions
    that 'leaked' (known to the platform)."""
    def __init__(self, seed):
        rng = np.random.default_rng([seed, 99])
        self.item_id = f"code-{seed}"
        self.approaches = [rng.integers(0, VOCAB, rng.integers(50, 80)) for _ in range(3)]
        self.leaks = [perturb(self.approaches[k], 0.2, rng) for k in rng.choice(3, 2, replace=False)]


def perturb(tokens, rate, rng):
    """Personal variation: rename ~rate of tokens and insert or drop a few."""
    t = tokens.copy()
    m = rng.random(len(t)) < rate
    t[m] = rng.integers(0, VOCAB, m.sum())
    for _ in range(rng.poisson(len(t) * rate / 4)):
        i = rng.integers(0, len(t))
        t = np.delete(t, i) if rng.random() < 0.5 else np.insert(t, i, rng.integers(0, VOCAB))
    return t


def _answer_text(tokens):
    return " ".join(f"t{x}" for x in tokens)


class _Session:
    def __init__(self, tenant_id, session_id, subject_ref, assessment_id, item_id, t0):
        self.events, self.t, self.base = [], t0, dict(subject_ref=subject_ref, session_id=session_id,
                                                      assessment_id=assessment_id, item_id=item_id)
        self.tenant_id, self.session_id = tenant_id, session_id
        self.emit("session", "started")

    def emit(self, family, type_, **payload):
        self.events.append({"event_id": f"{self.session_id}-{len(self.events)}", "tenant_id": self.tenant_id,
                            "family": family, "type": type_, "schema_version": SCHEMA_VERSION,
                            "ts": round(self.t, 3), "payload": {**self.base, **payload}, "synthetic": True})

    def wait(self, s):
        self.t += max(0.0, s)

    def keys(self, n, key_ms, cv, rng):
        """A burst of n keystrokes; the client reports the burst's mean and sd of key intervals."""
        iv = key_ms * rng.lognormal(-0.5 * np.log1p(cv ** 2), np.sqrt(np.log1p(cv ** 2)), n)
        self.wait(iv.sum() / 1000)
        self.emit("editor", "insert", n=int(n), via="key", key_ms_mean=round(float(iv.mean()), 1),
                  key_ms_sd=round(float(iv.std()), 1))

    def insert(self, n, via):
        self.wait(0.05)
        self.emit("editor", "insert", n=int(n), via=via)

    def delete(self, n):
        self.wait(0.15 * n ** 0.5)
        self.emit("editor", "delete", n=int(n))

    def away(self, s):
        self.emit("focus", "blur")
        self.wait(s)
        self.emit("focus", "focus")

    def submit(self, tokens):
        self.wait(1.0)
        self.emit("session", "submitted", answer=_answer_text(tokens))


def _person(group, rng):
    med, sd, burst, pause, p_del = _GROUP[group]
    return {"group": group, "key_ms": med * rng.lognormal(0, sd), "cv": rng.uniform(0.35, 0.7),
            "burst": burst * rng.lognormal(0, 0.2), "pause": pause * rng.lognormal(0, 0.3), "p_del": p_del,
            "p_blur": rng.uniform(0.0, 0.06), "p_ownpaste": rng.uniform(0.0, 0.04)}


def _write_honestly(s, p, n_chars, rng, think=1.0, edits=1.0, blur=1.0):
    """Generative model of writing n_chars: bursts, thinking pauses, corrections, look-ups, own copy-paste."""
    done = 0
    while done < n_chars:
        s.wait(rng.lognormal(np.log(p["pause"] * think), 0.8) if rng.random() < 0.3 else rng.exponential(0.6))
        if rng.random() < p["p_blur"] * blur:
            s.away(rng.lognormal(np.log(15), 0.7))
        if p["group"] == "speech_to_text" and rng.random() < 0.7:
            n = int(min(n_chars - done, rng.integers(15, 90)))
            s.wait(n * 0.06)
            s.insert(n, "composition")
        elif done > 40 and rng.random() < p["p_ownpaste"]:
            n = int(min(n_chars - done, rng.integers(10, 60)))
            s.insert(n, "paste")
        else:
            n = int(min(n_chars - done, max(1, rng.geometric(1 / p["burst"]))))
            s.keys(n, p["key_ms"], p["cv"], rng)
        done += n
        if rng.random() < p["p_del"] * edits:
            k = int(rng.integers(1, 16))
            s.delete(k)
            done -= k


def session(item, label, variant, group, seed, tenant_id="sandbox", assessment_id="a-sandbox", t0=0.0):
    """One candidate attempting one item. Returns (events, labels)."""
    rng = np.random.default_rng(seed)
    p = _person(group, rng)
    sid = f"s{seed if np.isscalar(seed) else '-'.join(map(str, seed))}"
    s = _Session(tenant_id, sid, f"cand-{sid}", assessment_id, item.item_id, t0)
    s.wait(rng.lognormal(np.log(40), 0.5))                                          # reading the question
    if label == "honest":
        ans = perturb(item.approaches[rng.integers(3)], 0.2, rng)
        _write_honestly(s, p, len(_answer_text(ans)), rng)
    elif label == "TC-02":                                                          # in-editor AI paste
        ans = perturb(item.approaches[rng.integers(3)], 0.1, rng)
        n = len(_answer_text(ans))
        s.away(rng.lognormal(np.log(45), 0.5))                                      # obtaining the answer elsewhere
        if variant == "whole":
            s.insert(n, "paste")
            _write_honestly(s, p, int(n * rng.uniform(0.02, 0.1)), rng, think=0.5)
        elif variant == "chunked":
            parts = rng.multinomial(n, np.ones(k := int(rng.integers(3, 7))) / k)
            for m in parts:
                s.insert(m, "paste")
                s.wait(rng.lognormal(np.log(8), 0.5))
                if rng.random() < 0.5:
                    s.away(rng.lognormal(np.log(10), 0.5))
        elif variant == "paste_edit":
            s.insert(int(n * rng.uniform(0.5, 0.8)), "paste")
            _write_honestly(s, p, int(n * rng.uniform(0.2, 0.5)), rng)
        else:                                                                       # retype: humanised, no paste
            _write_honestly(s, p, n, rng, think=0.25, edits=0.3, blur=6.0)
    elif label == "TC-05":                                                          # answer-leak reuse
        rate = {"pasted": 0.08, "typed": 0.08, "heavy_edit": 0.3}[variant]
        ans = perturb(item.leaks[rng.integers(len(item.leaks))], rate, rng)
        n = len(_answer_text(ans))
        if variant == "pasted":
            s.insert(n, "paste")
            _write_honestly(s, p, int(n * 0.05), rng)
        else:
            _write_honestly(s, p, n, rng, think=0.6)
    elif label == "TC-12":                                                          # scripted or agentic input
        ans = perturb(item.approaches[rng.integers(3)], 0.1, rng)
        n = len(_answer_text(ans))
        key_ms = rng.choice([30, 50, 100, rng.uniform(80, 250)])
        cv = {"fixed": 0.0, "jittered": rng.uniform(0.05, 0.15), "humanised": rng.uniform(0.3, 0.6)}[variant]
        done = 0
        while done < n:
            m = int(min(n - done, rng.integers(40, 200) if variant != "humanised" else rng.geometric(1 / 30)))
            s.keys(m, key_ms, cv, rng) if cv > 0 else (s.wait(m * key_ms / 1000), s.emit(
                "editor", "insert", n=m, via="key", key_ms_mean=float(key_ms), key_ms_sd=0.0))
            done += m
            s.wait(rng.lognormal(np.log(4), 0.9) if variant == "humanised" else rng.uniform(0.2, 0.5))
            if variant == "humanised" and rng.random() < 0.1:
                s.delete(int(rng.integers(1, 6)))
    else:
        raise ValueError(label)
    s.submit(ans)
    return s.events, {"label": label, "variant": variant, "subgroup": group, "session_id": sid}


def cohort(n, attack_share, seed, holdout=False, items=None):
    """n sessions; attack_share split evenly over the three attack classes. Training cohorts never contain
    holdout-only variants; holdout cohorts contain every variant."""
    rng = np.random.default_rng([seed, 1])
    items = items or [Item(seed * 1000 + k) for k in range(20)]
    groups, gp = list(SUBGROUPS), list(SUBGROUPS.values())
    out = []
    for i in range(n):
        if rng.random() < attack_share:
            label = CLASSES[1 + rng.integers(3)]
            options = [v for v, h_only in VARIANTS[label].items() if holdout or not h_only]
            variant = options[rng.integers(len(options))]
        else:
            label, variant = "honest", "-"
        item = items[rng.integers(len(items))]
        ev, lab = session(item, label, variant, groups[rng.choice(len(groups), p=gp)], [seed, i])
        lab["item"] = item
        out.append((ev, lab))
    return out


# ---------- Phase 3b: collusion rings (TC-06) and item harvesting (TC-15) ----------

def collusion_cohort(n_honest, n_rings, seed, edit_rate=(0.03, 0.12), items=None):
    """Answers only (the ring signal is cross-session). Each ring of 2-5 members shares one answer and edits it
    lightly; members submit within minutes of each other. Returns rows of (session_id, item_id, answer_text,
    submit_ts, label) with label 'honest' or 'ring-<k>'."""
    rng = np.random.default_rng([seed, 66])
    items = items or [Item(seed * 1000 + k) for k in range(10)]
    rows = []
    for i in range(n_honest):
        it = items[rng.integers(len(items))]
        rows.append((f"h{seed}-{i}", it.item_id, _answer_text(perturb(it.approaches[rng.integers(3)], 0.2, rng)),
                     float(rng.uniform(0, 7 * 86400)), "honest"))
    for r in range(n_rings):
        it = items[rng.integers(len(items))]
        shared = perturb(it.approaches[rng.integers(3)], 0.2, rng)
        t0 = float(rng.uniform(0, 7 * 86400))
        for m in range(int(rng.integers(2, 6))):
            rows.append((f"r{seed}-{r}-{m}", it.item_id, _answer_text(perturb(shared, rng.uniform(*edit_rate), rng)),
                         t0 + float(rng.exponential(600)), f"ring-{r}"))
    return rows


def harvesting_accounts(n_honest, n_harvesters, seed, n_items=30):
    """Per-account session summaries: (account, n_sessions, share_empty_submissions, median_session_s, label).
    Harvesters open many items quickly and submit little (to copy the questions out)."""
    rng = np.random.default_rng([seed, 77])
    out = []
    for i in range(n_honest):
        k = int(rng.integers(1, 4))
        out.append((f"acct-h{i}", k, float(rng.binomial(k, 0.05) / k), float(rng.lognormal(np.log(600), 0.5)), "honest"))
    for i in range(n_harvesters):
        k = int(rng.integers(8, n_items))
        out.append((f"acct-x{i}", k, float(rng.binomial(k, rng.uniform(0.6, 1.0)) / k),
                    float(rng.lognormal(np.log(45), 0.6)), "TC-15"))
    return out
