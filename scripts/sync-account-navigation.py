"""Keep the physical upper-left access controls consistent on served HTML pages."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
language = re.compile(r'<a\b[^>]*>\s*(?:English|EN|العربية|AR)\s*</a>', re.I)
icon = '<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg>'
for p in sorted(root.rglob('*.html')):
    path = p.relative_to(root)
    if path.parts[0] in {'scripts','automation','docs','node_modules','.git'} or p.name.startswith('google'):
        continue
    s = p.read_text()
    if 'class="osoul-account-bar"' in s:
        continue
    en = path.parts[0] == 'en'
    header = re.search(r'<header\b.*?</header>',s,re.S)
    match = language.search(header[0] if header else s)
    if match:
        switch = match[0]
        offset = header.start() if header else 0
        a, b = match.span()
        s = s[:a+offset] + s[b+offset:]
    elif path.as_posix() == 'pilot/index.html':
        switch = re.search(r'<button[^>]*id="language".*?</button>',s)[0]
        s = s.replace(switch,'',1)
    else:
        raise ValueError(path)
    href = '/en/login/' if en else '/login/'
    label = 'Sign in' if en else 'تسجيل الدخول'
    login = f'<a class="osoul-account-link" href="{href}">{icon}<span>{label}</span></a>'
    if path.as_posix() == 'pilot/index.html':
        login = login.replace('</a>','</a>') + login.replace('href="/login/"','lang="en" href="/en/login/"').replace(label,'Sign in')
    bar = f'<div class="osoul-account-bar"><div class="osoul-account-controls">{login}{switch}</div></div>'
    s = re.sub(r'<div class="access-strip">\s*<a[^>]+>.*?</a>\s*</div>', '', s, count=1, flags=re.S)
    s = s.replace('</head>', '<link rel="stylesheet" href="/assets/account-navigation.css"></head>',1)
    s = re.sub(r'(<body\b[^>]*>)',lambda m:m[0]+bar,s,count=1,flags=re.I)
    p.write_text(s)
