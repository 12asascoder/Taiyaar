"""Start the twin gateway and the reference host. Usage: python3 run.py [host_port] [twin_port]"""
import os
import secrets
import sys
import threading

from host.plugin import Plugin
from host.refhost import HostStore, serve as serve_host
from twin.gateway import Twin, serve as serve_twin
from twin.store import Store

host_port, twin_port = (int(a) for a in (sys.argv[1:] + ["8701", "8702"])[:2])
os.makedirs("var", exist_ok=True)
store = Store("var/twin.db")
if not store.tenant("demo"):   # stands in for the one-time marketplace install
    store.add_tenant("demo", secrets.token_hex(32), "refhost")
twin_srv = serve_twin(Twin(store), twin_port)
threading.Thread(target=twin_srv.serve_forever, daemon=True).start()
plugin = Plugin(f"http://127.0.0.1:{twin_port}", "demo", store.tenant("demo")[0], outbox_path="var/outbox.json")
print(f"reference host http://127.0.0.1:{host_port}  twin gateway http://127.0.0.1:{twin_port}", flush=True)
serve_host(HostStore("var/host.db"), plugin, host_port, record_dir="data/consented").serve_forever()
