"""Phase 4: train our own small code model from scratch and test it against targets T1–T5 (fixed in Phase 0).

Data: D-CODE-PSF only, the Python standard library on this machine (PSF licence), split by file into
train / val / test (80/10/10 by path hash). No downloads (D-028). Evaluation items: D-ITEMS-EASY (eval only).

  python3 studies/phase4_lm.py prepare   # tokenizer (T1) and Kneser-Ney 5-gram baseline
  python3 studies/phase4_lm.py train     # transformer; best checkpoint by validation loss
  python3 studies/phase4_lm.py eval      # T2 (test cross-entropy vs KN5), T3 (pass@10 in a no-network sandbox), T4, T5

Known limitation: a small in-house model will likely be much weaker than the tools real cheaters use. Detection
recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with
consented human red-team sessions.
"""
import ast
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile
import time

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import lm  # noqa: E402

OUT = os.path.join(ROOT, "results/phase4")
MODEL_DIR = os.path.join(ROOT, "models/lm")
VOCAB = 8192
CFG = dict(d=256, layers=6, heads=8, ctx=256, drop=0.1)
TRAIN_SECONDS = int(os.environ.get("TRAIN_SECONDS", 40 * 60))
SANDBOX = ["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)(deny network*)"]


def corpus():
    import sysconfig
    lib = sysconfig.get_paths()["stdlib"]
    split = {"train": [], "val": [], "test": []}
    for r, dirs, files in os.walk(lib):
        dirs[:] = sorted(d for d in dirs if d not in ("site-packages", "__pycache__"))
        for f in sorted(files):
            if f.endswith(".py"):
                rel = os.path.relpath(os.path.join(r, f), lib)
                u = int(hashlib.sha256(rel.encode()).hexdigest()[:8], 16) / 2 ** 32
                text = open(os.path.join(r, f), encoding="utf-8", errors="replace").read()
                split["train" if u < 0.8 else "val" if u < 0.9 else "test"].append((rel, text))
    return lib, split


def prepare():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(MODEL_DIR, exist_ok=True)
    lib, split = corpus()
    t0 = time.time()
    train_text = "\n\n".join(t for _, t in split["train"])
    bpe = lm.BPE.train(train_text, VOCAB)
    json.dump({"merges": bpe.merges}, open(os.path.join(MODEL_DIR, "bpe.json"), "w"))
    tok = {}
    for k, files in split.items():
        tok[k] = np.array(bpe.encode("\n\n".join(t for _, t in files)), np.int16)
        np.save(os.path.join(MODEL_DIR, f"{k}.npy"), tok[k])
    test_bytes = len("\n\n".join(t for _, t in split["test"]).encode())
    t1 = {"target": ">= 3 bytes per token on held-out code", "bytes_per_token": test_bytes / len(tok["test"]),
          "baseline_bytes_per_token": 1.0}
    t1["pass"] = t1["bytes_per_token"] >= 3
    kn = lm.KN5(tok["train"], VOCAB)
    np.save(os.path.join(OUT, "kn5_test_logprob.npy"), kn.logprob(tok["test"]))
    info = {"stdlib": lib, "licence": "PSF License (LICENSE.txt in that folder)",
            "files": {k: len(v) for k, v in split.items()}, "tokens": {k: int(len(v)) for k, v in tok.items()},
            "bytes": {k: len("\n\n".join(t for _, t in v).encode()) for k, v in split.items()},
            "T1": t1, "prepare_s": round(time.time() - t0, 1)}
    json.dump(info, open(os.path.join(OUT, "prepare.json"), "w"), indent=1)
    print(info)


def _device():
    import torch
    return "mps" if torch.backends.mps.is_available() else "cpu"


def train():
    import torch
    torch.manual_seed(0)
    dev = _device()
    tr = torch.tensor(np.load(os.path.join(MODEL_DIR, "train.npy")).astype(np.int64))
    va = torch.tensor(np.load(os.path.join(MODEL_DIR, "val.npy")).astype(np.int64))
    model = lm.GPT(VOCAB, **CFG).to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=6e-4, betas=(0.9, 0.95), weight_decay=0.1)
    B, T = 32, CFG["ctx"]
    g = torch.Generator().manual_seed(0)

    def batch(data):
        i = torch.randint(0, len(data) - T - 1, (B,), generator=g)
        x = torch.stack([data[j:j + T] for j in i])
        y = torch.stack([data[j + 1:j + T + 1] for j in i])
        return x.to(dev), y.to(dev)

    @torch.no_grad()
    def val_loss():
        model.eval()
        losses = []
        for s in range(0, len(va) - T - 1, T * 8)[:60]:
            x = torch.stack([va[j:j + T] for j in range(s, min(s + T * 8, len(va) - T - 1), T)]).to(dev)
            y = torch.stack([va[j + 1:j + T + 1] for j in range(s, min(s + T * 8, len(va) - T - 1), T)]).to(dev)
            losses.append(torch.nn.functional.cross_entropy(model(x).flatten(0, 1), y.flatten()).item())
        model.train()
        return float(np.mean(losses))

    t0, step, log, best = time.time(), 0, [], (1e9, 0)
    est_steps = None
    while time.time() - t0 < TRAIN_SECONDS:
        if step == 200:
            est_steps = int(TRAIN_SECONDS / ((time.time() - t0) / 200))
        total = est_steps or 10 ** 9
        lr = 6e-4 * min(1, (step + 1) / 200) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * min(1, step / total))))
        for pg in opt.param_groups:
            pg["lr"] = lr
        x, y = batch(tr)
        loss = torch.nn.functional.cross_entropy(model(x).flatten(0, 1), y.flatten())
        opt.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        step += 1
        if step % int(os.environ.get("EVAL_EVERY", 500)) == 0:
            v = val_loss()
            log.append({"step": step, "train_loss": round(loss.item(), 4), "val_loss": round(v, 4),
                        "tokens_seen": step * B * T, "elapsed_s": round(time.time() - t0, 1)})
            print(log[-1], flush=True)
            if v < best[0]:
                best = (v, step)
                torch.save(model.state_dict(), os.path.join(MODEL_DIR, "gpt.pt"))
    json.dump({"config": CFG, "vocab": VOCAB, "params": lm.n_params(model), "steps": step, "batch": [B, T],
               "best_val_loss": best[0], "best_step": best[1], "epochs_seen": step * B * T / len(tr),
               "device": dev, "train_s": round(time.time() - t0, 1), "log": log, "seed": 0},
              open(os.path.join(OUT, "train.json"), "w"), indent=1)


def run_sandboxed(code, timeout=5):
    """Run untrusted model output with network denied, isolated mode, a time limit and a throwaway folder."""
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "c.py")
        with open(p, "w") as fh:
            fh.write(code)
        try:
            r = subprocess.run(SANDBOX + [sys.executable, "-I", p], cwd=d, capture_output=True, timeout=timeout)
            return r.returncode == 0
        except subprocess.TimeoutExpired:
            return False


def _completion_body(text):
    """Keep the indented function body; stop at the first non-indented, non-blank line."""
    out = []
    for line in text.split("\n"):
        if line.strip() and not line.startswith((" ", "\t")):
            break
        out.append(line)
    return "\n".join(out).rstrip() + "\n"


def _fn_ast(src, name):
    try:
        fn = next(n for n in ast.walk(ast.parse(src)) if isinstance(n, ast.FunctionDef) and n.name == name)
    except (SyntaxError, StopIteration):
        return None
    fn.body = [b for b in fn.body if not (isinstance(b, ast.Expr) and isinstance(getattr(b, "value", None), ast.Constant))]
    return ast.dump(fn, annotate_fields=False)


def evaluate():
    import torch
    from twin.stats import wilson
    dev = _device()
    bpe = lm.BPE(json.load(open(os.path.join(MODEL_DIR, "bpe.json")))["merges"])
    model = lm.GPT(VOCAB, **CFG).to(dev)
    model.load_state_dict(torch.load(os.path.join(MODEL_DIR, "gpt.pt"), map_location=dev))
    model.eval()
    test = np.load(os.path.join(MODEL_DIR, "test.npy")).astype(np.int64)
    kn_lp = np.load(os.path.join(OUT, "kn5_test_logprob.npy"))           # covers tokens 4.. of the stream
    T = CFG["ctx"]
    # T2: model log-prob on the same positions, with up to T-1 tokens of context (sliding windows, stride T/2)
    lp = np.full(len(test), np.nan)
    with torch.no_grad():
        for s in range(0, len(test) - 1, T // 2):
            w = torch.tensor(test[s:s + T + 1])[None].to(dev)
            if w.shape[1] < 2:
                break
            out = torch.log_softmax(model(w[:, :-1]).float(), -1)[0]
            tgt = w[0, 1:]
            l = out.gather(1, tgt[:, None])[:, 0].cpu().numpy()
            start = 0 if s == 0 else T // 2
            lp[s + 1 + start:s + 1 + len(l)] = l[start:]
    pos = np.arange(4, len(test))
    m_ce, k_ce = -lp[pos], -kn_lp
    ok = ~np.isnan(m_ce)
    diff = (k_ce - m_ce)[ok]
    blocks = diff[: len(diff) // 256 * 256].reshape(-1, 256).mean(1)        # bootstrap over 256-token blocks
    rng = np.random.default_rng(0)
    boots = [blocks[rng.integers(0, len(blocks), len(blocks))].mean() for _ in range(2000)]
    t2 = {"target": "model cross-entropy below KN 5-gram on test, 95% interval", "model_nats_per_token": float(m_ce[ok].mean()),
          "kn5_nats_per_token": float(k_ce[ok].mean()), "gain_nats": float(diff.mean()),
          "ci95": [float(np.quantile(boots, 0.025)), float(np.quantile(boots, 0.975))], "n_tokens": int(ok.sum())}
    t2["pass"] = t2["ci95"][0] > 0

    # T3: pass@10 on easy items, executed in the no-network sandbox (T5)
    items = json.load(open(os.path.join(ROOT, "data/items/easy_code.json")))["items"]
    gen = torch.Generator().manual_seed(0)
    per_item = []
    for it in items:
        name = it["id"]
        ref = _fn_ast(it["prompt"] + it["reference"], name)
        prompt = bpe.encode(it["prompt"])
        passes, novel = 0, set()
        for k in range(10):
            ids = model.sample(prompt, 80, gen=gen,
                               stop=lambda o: "\n" in (t := bpe.decode(o)) and any(
                                   l.strip() and not l.startswith((" ", "\t")) for l in t.split("\n")[1:]))
            body = _completion_body(bpe.decode(ids))
            src = it["prompt"] + body
            if run_sandboxed(src + "\n" + it["tests"]):
                passes += 1
                a = _fn_ast(src, name)
                if a and a != ref:
                    novel.add(a)
        per_item.append({"id": name, "passes_of_10": passes, "novel_passing_variants": len(novel)})
    solved = sum(p["passes_of_10"] > 0 for p in per_item)
    lo, hi = wilson(solved, len(items))
    t3 = {"target": "pass@10 >= 30% and >= 3 novel passing variants per item", "pass_at_10": solved / len(items),
          "ci95": [lo, hi], "items_with_3_novel": sum(p["novel_passing_variants"] >= 3 for p in per_item),
          "per_item": per_item}
    t3["pass"] = t3["pass_at_10"] >= 0.3 and t3["items_with_3_novel"] == len(items)
    t4 = {"target": "detector trained with model-made paste variants has TC-02 holdout recall >= without",
          "status": "insufficient_evidence",
          "reason": "The Phase 3 session simulator's TC-02 features (paste share, timing, focus) do not depend on "
                    "answer content, so model-made variants cannot change TC-02 recall there. A content-aware "
                    "test needs real paste telemetry from consented red-team sessions.", "pass": None}
    t5 = {"target": "serving in a no-egress sandbox; only labels and metrics leave it",
          "evidence": "generated code ran under sandbox-exec with network denied, python -I, a temp folder and "
                      "a 5 s limit; outputs kept are pass/fail counts and AST-difference counts only",
          "network_blocked_check": not run_sandboxed(
              "import socket\nsocket.create_connection(('1.1.1.1', 80), timeout=3)")}
    t5["pass"] = t5["network_blocked_check"]
    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "T2": t2, "T3": t3, "T4": t4, "T5": t5,
           "limitation": "A small in-house model will likely be much weaker than the tools real cheaters use. "
                         "Detection recall measured against it must not be presented as recall against real "
                         "LLM-assisted cheating. Validate with consented human red-team sessions."}
    json.dump(res, open(os.path.join(OUT, "eval.json"), "w"), indent=1)
    print(json.dumps({k: (v if k != "T3" else {**v, "per_item": "..."}) for k, v in res.items()}, indent=1))


if __name__ == "__main__":
    {"prepare": prepare, "train": train, "eval": evaluate}[sys.argv[1]]()
