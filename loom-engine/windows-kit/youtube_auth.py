"""Mint a YouTube OAuth refresh token for the leads board (loopback desktop flow)."""
import argparse
import json
import os
import secrets
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN_URL = 'https://oauth2.googleapis.com/token'
SCOPES = ('https://www.googleapis.com/auth/youtube.upload '
          'https://www.googleapis.com/auth/youtube.readonly')


class Catcher(BaseHTTPRequestHandler):
    def do_GET(self):
        parts = urllib.parse.urlsplit(self.path)
        params = urllib.parse.parse_qs(parts.query)
        code = (params.get('code') or [None])[0]
        error = (params.get('error') or [None])[0]
        state = (params.get('state') or [None])[0]
        if state != self.server.expected_state:
            self.send_error(400)
            return
        if code or error:
            self.server.code, self.server.error = code, error
            body = (b'<html><body style="font:16px system-ui;padding:40px">'
                    b'YouTube authorization received. You can close this tab.</body></html>')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_error(404)

    def log_message(self, *args):
        return


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-id', default=os.environ.get('YOUTUBE_CLIENT_ID', ''))
    parser.add_argument('--client-secret', default=os.environ.get('YOUTUBE_CLIENT_SECRET', ''))
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--out', type=Path, default=Path('youtube.env'))
    args = parser.parse_args()
    if not args.client_id or not args.client_secret:
        raise SystemExit('Set --client-id and --client-secret (or YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET).')
    redirect = f'http://127.0.0.1:{args.port}/'
    expected = secrets.token_urlsafe(16)
    query = urllib.parse.urlencode({
        'client_id': args.client_id, 'redirect_uri': redirect, 'response_type': 'code',
        'scope': SCOPES, 'access_type': 'offline', 'prompt': 'consent', 'state': expected,
    })
    link = AUTH_URL + '?' + query
    server = HTTPServer(('127.0.0.1', args.port), Catcher)
    server.expected_state = expected
    server.code, server.error = None, None
    print('Waiting for Google consent on ' + redirect, flush=True)
    if not webbrowser.open(link):
        print('Open this URL in a browser:\n' + link, flush=True)
    server.handle_request()
    if server.error or not server.code:
        raise SystemExit('Authorization failed: ' + str(server.error or 'no code returned'))
    body = urllib.parse.urlencode({
        'code': server.code, 'client_id': args.client_id, 'client_secret': args.client_secret,
        'redirect_uri': redirect, 'grant_type': 'authorization_code',
    }).encode()
    request = urllib.request.Request(TOKEN_URL, data=body,
                                     headers={'Content-Type': 'application/x-www-form-urlencoded'})
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.load(response)
    refresh = payload.get('refresh_token')
    if not refresh:
        raise SystemExit('No refresh token returned. Revoke the previous consent and retry.')
    args.out.write_text(
        f'YOUTUBE_CLIENT_ID={args.client_id}\n'
        f'YOUTUBE_CLIENT_SECRET={args.client_secret}\n'
        f'YOUTUBE_REFRESH_TOKEN={refresh}\n', encoding='utf-8')
    args.out.chmod(0o600)
    print(f'Wrote {args.out}. Merge it into leads.env and delete the extra file.', flush=True)


if __name__ == '__main__':
    main()
