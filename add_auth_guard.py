#!/usr/bin/env python3
"""
add_auth_guard.py: put the sign-in guard into every CBS page.

Run it in the folder that holds the CBS .html files (the repository root):
    python add_auth_guard.py            # patch the pages
    python add_auth_guard.py --remove   # take the guard out again
    python add_auth_guard.py --check    # list pages that do not have it

It inserts   <script src="auth-guard.js"></script>   before the first <script> of each page, so the guard runs before
the page's own code. Safe to run again: pages that already have it are left alone. The sign-in pages are skipped.
"""
import glob, os, re, sys

TAG = '<script src="auth-guard.js"></script>'
SKIP = {'login.html', 'login22.html', 'login-cbs.html',
        'index.html', 'index2.html', 'index22.html'}   # index*: public loan forms used by customers

def main():
    mode = 'patch'
    if '--remove' in sys.argv: mode = 'remove'
    if '--check' in sys.argv: mode = 'check'
    done = skipped = missing = 0
    for path in sorted(glob.glob('*.html')):
        if path in SKIP: continue
        raw = open(path, 'rb').read()
        text = raw.decode('utf-8', errors='surrogateescape')
        has = 'auth-guard.js' in text
        if mode == 'check':
            if not has: print('missing:', path); missing += 1
            continue
        if mode == 'remove':
            new = re.sub(r'[ \t]*<script src="auth-guard.js"></script>[ \t]*\r?\n', '', text)
            if new != text: open(path, 'wb').write(new.encode('utf-8', errors='surrogateescape')); done += 1
            continue
        if has: skipped += 1; continue
        m = re.search(r'<script\b', text, re.I)
        if not m:
            m = re.search(r'</head>', text, re.I)
            if not m: print('no <script> or </head> in', path, '(skipped)'); continue
        nl = '\r\n' if '\r\n' in text else '\n'
        # keep the page's own indentation: indent + TAG + newline + indent + <script ...
        line_start = text.rfind('\n', 0, m.start()) + 1
        lead = text[line_start:m.start()]
        indent = lead if lead.strip() == '' else ''
        new = text[:m.start()] + TAG + nl + indent + text[m.start():]
        open(path, 'wb').write(new.encode('utf-8', errors='surrogateescape')); done += 1
    if mode == 'check': print('pages without the guard:', missing)
    else: print(('removed from' if mode == 'remove' else 'added to') + ' %d page(s); %d already had it' % (done, skipped))

if __name__ == '__main__':
    main()
