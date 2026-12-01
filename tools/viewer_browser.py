"""Dev-only headless preview of the files included by the Pages workflow."""
import json
import mimetypes
import re
import sys
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://pages.invalid/bin-library/'
ASSET = re.compile(r'(?:index\.html|(?:src|thumbs|vendor/three)/[\w./-]+|bins/(?:index|b\d{3})\.json|LICENSE(?:-BINS)?|NOTICE)\Z')


@contextmanager
def browser_page(width, height, motion, external, local=None, webgl=True, site_root=ROOT):
    with sync_playwright() as driver:
        bundled = Path(driver.chromium.executable_path)
        chrome = Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
        shells = sorted((Path.home() / 'Library/Caches/ms-playwright').glob(
            'chromium_headless_shell-*/*/chrome-headless-shell'), reverse=True)
        executable = next((p for p in [*shells, bundled, chrome] if p.is_file()), None)
        args = ['--single-process', '--no-zygote']
        args += ['--in-process-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl',
                 '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] if webgl else ['--disable-gpu', '--disable-webgl']
        browser = driver.chromium.launch(headless=True, args=args,
            executable_path=str(executable) if executable else None)
        try:
            context = browser.new_context(viewport={'width': width, 'height': height},
                                          reduced_motion=motion, service_workers='block')
            errors = []
            def route(request):
                url = request.request.url
                if not url.startswith(SITE):
                    return external(request)
                path = urlsplit(url).path[len('/bin-library/'):] or 'index.html'
                if '..' in path.split('/') or not ASSET.fullmatch(path):
                    errors.append('Unexpected asset '+path)
                    return request.abort()
                if local and local(request, path):
                    return
                file = site_root / path
                if not file.is_file():
                    errors.append('Missing asset '+path)
                    return request.abort()
                request.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            context.route('**/*', route)
            page = context.new_page()
            page.set_default_timeout(90000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            try:
                yield page, errors
            finally:
                # Keep interception active until the disposable tab is closed.
                if not page.is_closed() and browser.is_connected():
                    page.close(run_before_unload=False)
        finally:
            browser.close()


def capture(directory):
    history = json.load(sys.stdin)
    def external(route):
        from urllib.parse import parse_qs
        url = urlsplit(route.request.url)
        action = parse_qs(url.query).get('action', [''])[0]
        if url.netloc == 'loopfunder.com' and url.path == '/api/desk' and action in history:
            return route.fulfill(json=history[action], headers={'Access-Control-Allow-Origin': '*'})
        route.abort()
    with browser_page(1200, 850, 'reduce', external, webgl=False) as (page, errors):
        page.goto(SITE+'?replay=1#drawer', wait_until='commit')
        slider = page.locator('#scrub')
        page.locator('#scrub[max]:enabled').wait_for()
        steps = int(slider.get_attribute('max'))
        drawer = page.locator('#drawer')
        for i in range(steps+1):
            slider.evaluate('(s,n)=>{s.value=n;s.dispatchEvent(new Event("input"));}', i)
            drawer.screenshot(path=directory / f'frame-{i:05}.png')
        drawer.screenshot(path=directory / 'poster.jpg', type='jpeg', quality=88)
        if errors:
            raise RuntimeError(errors)
        print(steps)


if __name__ == '__main__':
    capture(Path(sys.argv[1]))
