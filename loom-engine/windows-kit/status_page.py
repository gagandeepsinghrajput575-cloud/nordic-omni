"""Read-only Windows queue status. Serves only the Windows loopback address."""
import argparse
import html
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from worker import ID


def read_object(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def status_rows(shared):
    packets = sorted(p for p in (shared/'requests').iterdir()
                     if ID.fullmatch(p.name) and p.is_dir()) if (shared/'requests').is_dir() else []
    for folder in packets:
        ready = folder/'ready.json'
        if not ready.is_file():
            continue
        request = read_object(ready)
        result = read_object(shared/'results'/folder.name/'status.json')
        if request.get('id') != folder.name:
            state = 'Invalid request'
        else:
            state = result.get('state', 'Waiting for Windows worker')
        yield request.get('slug', 'Unknown'), request.get('channel', ''), state, folder.name


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') not in {'127.0.0.1:3113', 'localhost:3113'} or self.path != '/':
            self.send_error(404)
            return
        shared = self.server.shared
        try:
            rows = list(status_rows(shared))
            reachable = shared.is_dir()
        except OSError:
            rows, reachable = [], False
        cells = ''.join('<tr>'+''.join(f'<td>{html.escape(str(cell))}</td>' for cell in row)+'</tr>' for row in rows)
        mount = html.escape(str(shared))
        body = f'''<!doctype html><html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Scalix Windows queue</title><style>
        body{{font:16px system-ui,sans-serif;max-width:880px;margin:40px auto;padding:0 20px;background:#161d18;color:#f1f4ee}}
        a{{color:#b9ecc8}}table{{border-collapse:collapse;width:100%}}td,th{{text-align:left;padding:10px;border-bottom:1px solid #637168;overflow-wrap:anywhere}}
        </style><h1>Windows render queue</h1>
        <p>Folder {'available' if reachable else 'unavailable'} · <code>{mount}</code></p>
        <p>This page reads job files. Keep Worker.cmd open in a separate terminal.</p>
        <p><a href="/">Refresh queue</a></p>
        <table><thead><tr><th>Lead</th><th>Channel</th><th>Status</th><th>Request</th></tr></thead>
        <tbody>{cells or '<tr><td colspan="4">No published requests in this folder yet.</td></tr>'}</tbody></table></html>'''.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('shared', type=Path)
    args = parser.parse_args()
    server = ThreadingHTTPServer(('127.0.0.1', 3113), Handler)
    server.shared = args.shared.resolve()
    print('Windows status page: http://127.0.0.1:3113', flush=True)
    server.serve_forever()
