"""Upload an approved outreach MP4 to YouTube as unlisted with the demo link."""
import argparse
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TOKEN_URL = 'https://oauth2.googleapis.com/token'
UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos'
API_URL = 'https://www.googleapis.com/youtube/v3/videos'


def metadata(company, link, title=None):
    title = (title or f'AI-demo til {company} · Scalix Elite').strip()[:100]
    description = (
        f'{link}\n\n'
        f'AI-demo og video for {company} fra Scalix Elite.\n'
        'Se hvordan receptionisten svarer, tager imod henvendelser og laver tilbud.'
    )
    return title, description[:5000]


def check_link(link):
    parts = urllib.parse.urlsplit(link)
    if parts.scheme not in ('http', 'https') or not parts.hostname:
        raise ValueError('Demo link must be a complete http(s) URL.')
    if parts.hostname in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Demo link must be reachable by the client, not loopback.')
    path = parts.path.lower()
    if path.startswith('/agency') or '/preview' in path:
        raise ValueError('Demo link must be the client demo URL, not an agency preview URL.')


def access_token(env):
    required = ('YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN')
    missing = [key for key in required if not env.get(key)]
    if missing:
        raise ValueError('Missing ' + ', '.join(missing) + ' in leads.env.')
    body = urllib.parse.urlencode({
        'client_id': env['YOUTUBE_CLIENT_ID'],
        'client_secret': env['YOUTUBE_CLIENT_SECRET'],
        'refresh_token': env['YOUTUBE_REFRESH_TOKEN'],
        'grant_type': 'refresh_token',
    }).encode()
    request = urllib.request.Request(TOKEN_URL, data=body,
                                     headers={'Content-Type': 'application/x-www-form-urlencoded'})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode('utf-8', 'replace')[:300]
        raise ValueError(f'YouTube token refresh failed ({error.code}): {detail}') from error
    token = payload.get('access_token')
    if not token:
        raise ValueError('YouTube token response contained no access_token.')
    return token


def start_upload(token, title, description, privacy):
    body = json.dumps({
        'snippet': {'title': title, 'description': description, 'categoryId': '27'},
        'status': {'privacyStatus': privacy, 'selfDeclaredMadeForKids': False},
    }).encode()
    request = urllib.request.Request(
        UPLOAD_URL + '?uploadType=resumable&part=snippet,status', data=body, method='POST',
        headers={'Authorization': 'Bearer ' + token,
                 'Content-Type': 'application/json; charset=UTF-8',
                 'X-Upload-Content-Type': 'video/mp4'})
    with urllib.request.urlopen(request, timeout=60) as response:
        location = response.headers.get('Location')
    if not location:
        raise ValueError('YouTube did not return an upload URL.')
    return location


def send_video(location, video):
    size = video.stat().st_size
    with video.open('rb') as stream:
        request = urllib.request.Request(location, data=stream, method='PUT',
                                         headers={'Content-Type': 'video/mp4',
                                                  'Content-Length': str(size)})
        with urllib.request.urlopen(request, timeout=1800) as response:
            return json.load(response)


def verify(token, video_id, description, privacy):
    request = urllib.request.Request(
        API_URL + '?part=snippet,status&id=' + urllib.parse.quote(video_id),
        headers={'Authorization': 'Bearer ' + token})
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.load(response)
    items = (payload or {}).get('items') or []
    if not items:
        raise ValueError('The uploaded video is not readable back yet.')
    item = items[0]
    problems = []
    if (item.get('status') or {}).get('privacyStatus') != privacy:
        problems.append('privacy is ' + str((item.get('status') or {}).get('privacyStatus')))
    if description not in ((item.get('snippet') or {}).get('description') or ''):
        problems.append('description does not contain the demo link')
    if problems:
        raise ValueError('YouTube verification failed: ' + '; '.join(problems))
    return item


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--video', type=Path)
    parser.add_argument('--company', required=True)
    parser.add_argument('--demo-link', required=True)
    parser.add_argument('--result', type=Path, required=True)
    parser.add_argument('--title')
    parser.add_argument('--privacy', default='unlisted', choices=['unlisted', 'private', 'public'])
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    check_link(args.demo_link)
    title, description = metadata(args.company, args.demo_link, args.title)
    result = {'title': title, 'description': description, 'privacy': args.privacy}
    if args.dry_run:
        result['dry_run'] = True
    else:
        if not args.video or not args.video.is_file():
            raise ValueError('Supply the rendered MP4 with --video.')
        env = dict(os.environ)
        token = access_token(env)
        location = start_upload(token, title, description, args.privacy)
        uploaded = send_video(location, args.video)
        video_id = uploaded.get('id')
        if not video_id:
            raise ValueError('YouTube returned no video id.')
        verify(token, video_id, args.demo_link, args.privacy)
        result.update({'video_id': video_id, 'watch_url': 'https://youtu.be/' + video_id,
                       'studio_url': 'https://studio.youtube.com/video/' + video_id + '/edit'})
    args.result.parent.mkdir(parents=True, exist_ok=True)
    args.result.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({key: result.get(key) for key in ('watch_url', 'privacy', 'dry_run') if key in result}), flush=True)


if __name__ == '__main__':
    main()
