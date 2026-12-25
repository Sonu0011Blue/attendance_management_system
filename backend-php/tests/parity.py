"""
Django/PHP parity suite.

Runs both backends on identical copies of the seeded development database, sends each the same
requests, and compares status codes, JSON bodies and the rows each one wrote.

    cd backend && venv/Scripts/python.exe ../backend-php/tests/parity.py

Needs: a seeded backend/dev.sqlite3 (never modified; it is copied) and `docker build -t ams-php backend-php`.
"""
import base64, hashlib, hmac, json, os, pathlib, sqlite3, struct, subprocess, sys, tempfile, time, uuid
import urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parents[2]
BACKEND = ROOT / 'backend'
SECRET = 'parity-suite-secret-key-not-used-anywhere-else-0123456789'
DJANGO, PHP = 'http://127.0.0.1:8101', 'http://127.0.0.1:8102'
ROLES = {'nomfa': 1, 'faculty': 2, 'hod': 3, 'admin': 4, 'principal': 5, 'office': 6}
passed, failures = 0, []


def check(name, ok, detail=''):
    global passed
    if ok:
        passed += 1
    else:
        failures.append(f'{name}: {detail}')


def call(base, method, path, token=None, body=None, headers=None, timeout=30):
    request = urllib.request.Request(base + '/api/v1/' + path, method=method,
                                     data=None if body is None else json.dumps(body).encode())
    request.add_header('Content-Type', 'application/json')
    if token:
        request.add_header('Authorization', 'Bearer ' + token)
    for key, value in (headers or {}).items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read()), response.headers
    except urllib.error.HTTPError as error:
        raw = error.read()
        return error.code, json.loads(raw) if raw[:1] == b'{' else {'raw': raw[:200].decode('utf-8', 'replace')}, error.headers


def differences(a, b, path=''):
    if path.endswith('.last_updated_at') and a and b:
        # Each backend stamps its own clock when it creates a missing session state.
        if abs((datetime.fromisoformat(a) - datetime.fromisoformat(b)).total_seconds()) < 60:
            return
    if isinstance(a, dict) and isinstance(b, dict):
        for key in sorted(set(a) | set(b)):
            if key not in a or key not in b:
                yield f'{path}.{key} only in {"django" if key in a else "php"}'
            else:
                yield from differences(a[key], b[key], f'{path}.{key}')
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            yield f'{path} length {len(a)} != {len(b)}'
        for i, (x, y) in enumerate(zip(a, b)):
            yield from differences(x, y, f'{path}[{i}]')
    elif isinstance(a, bool) != isinstance(b, bool) or a != b:
        yield f'{path}: django={a!r} php={b!r}'


def by_id(body):
    """Django leaves ties unordered, so compare list pages as sets of rows."""
    if isinstance(body.get('results'), list):
        body = {**body, 'results': sorted(body['results'], key=lambda r: r['id'])}
        body.pop('next'), body.pop('previous')
    return body


def same(name, method, path, token=None, body=None, errors_only=False):
    d, p = call(DJANGO, method, path, token, body), call(PHP, method, path, token, body)
    if d[0] != p[0]:
        return check(name, False, f'status django={d[0]} php={p[0]} {json.dumps(p[1])[:200]}')
    if d[0] >= 400:
        codes = d[1].get('error', {}).get('code'), p[1].get('error', {}).get('code')
        return check(name, codes[0] == codes[1], f'error code {codes}')
    diff = list(differences(by_id(d[1]), by_id(p[1])))
    check(name, not diff, '; '.join(diff[:4]) + f' ({len(diff)} differences)')


def totp(secret='JBSWY3DPEHPK3PXP'):
    digest = hmac.new(base64.b32decode(secret), struct.pack('>Q', int(time.time()) // 30), 'sha1').digest()
    return str((struct.unpack('>I', digest[(o := digest[19] & 15):o + 4])[0] & 0x7FFFFFFF) % 10 ** 6).zfill(6)


def prepare(target):
    source = sqlite3.connect(f'file:{(BACKEND / "dev.sqlite3").as_posix()}?mode=ro', uri=True)
    copy = sqlite3.connect(target)
    source.backup(copy)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    tokens = {}
    for role, user_id in ROLES.items():
        tokens[role] = uuid.uuid4().hex * 2
        digest = hashlib.sha256(tokens[role].encode()).hexdigest()
        copy.execute('INSERT INTO accounts_usertoken (key, key_hash, user_id, created_at, last_used_at, expires_at) VALUES (?,?,?,?,?,?)',
                     (digest, digest, user_id, str(now), str(now), str(now + timedelta(days=1))))
    copy.execute('UPDATE accounts_usermfa SET last_used_timestamp = 0, failed_attempts = 0, locked_until = NULL')
    # A login code with a known value, and a password-change code that must never open a session.
    for user_id, purpose, code in ((1, 'LOGIN', '246810'), (7, 'PASSWORD_CHANGE', '135791')):
        copy.execute('INSERT INTO accounts_emailotp (user_id, purpose, otp_hash, salt, attempts_remaining, is_used, expires_at, created_at) VALUES (?,?,?,?,3,0,?,?)',
                     (user_id, purpose, hashlib.sha256(f'salt:{code}'.encode()).hexdigest(), 'salt', str(now + timedelta(minutes=5)), str(now)))
    copy.commit()
    source.close()
    return copy, tokens


def written_rows(connection):
    queries = {
        'records': 'SELECT session_id, student_id, status, marked_by_id FROM attendance_attendancerecord ORDER BY 1, 2',
        'states': 'SELECT session_id, status, mode, finalized_by_id, finalized_at IS NULL FROM attendance_attendancesessionstate ORDER BY 1',
        'sessions': 'SELECT id, status FROM timetable_lecturesession ORDER BY 1',
        'topics': 'SELECT session_id, structured_topic, free_text_notes FROM timetable_lecturetopic ORDER BY 1',
        'warnings': "SELECT recipient_email, subject_line, body_text, notification_type FROM notifications_notificationoutbox ORDER BY 1, 2",
        'warning states': 'SELECT student_id, subject_id, is_currently_deficient, CAST(last_percentage AS REAL), reminder_count FROM notifications_notificationstate ORDER BY 1, 2',
        'audit': "SELECT action_type, entity_name, entity_id, new_values, old_values, reason FROM audit_auditentry WHERE action_type IN ('SESSION_FINALIZATION','SESSION_DRAFT_SAVE','SYNC_ATTENDANCE') ORDER BY 3, 1, 6",
        'sync log': 'SELECT idempotency_key, session_id, status, response_payload FROM synchronization_syncidempotencylog ORDER BY 1',
    }
    result = {}
    for name, sql in queries.items():
        result[name] = [tuple(json.loads(v) if isinstance(v, str) and v[:1] == '{' else v for v in row) for row in connection.execute(sql)]
    return result


def run_reads(tokens):
    lists = ['timetable/sessions/', 'timetable/sessions/?page=2', 'timetable/slots/', 'academics/departments/', 'academics/programs/', 'academics/academic-years/',
             'academics/semesters/', 'academics/divisions/', 'academics/subjects/', 'academics/time-slots/', 'rooms/rooms/', 'institutions/public/current/', 'auth/me/',
             'students/records/?page_size=200', 'students/records/?page=2&page_size=200', 'students/records/?search=patil', 'students/records/?batch=a1&department=CSE',
             'students/records/?year_of_study=3&status=ACTIVE', 'students/records/?page=99']
    jobs = [(f'{role} GET {path}', 'GET', path, token) for role, token in tokens.items() for path in lists]
    for role, token in tokens.items():
        for session in (1, 8, 9, 11, 12, 13, 14, 102, 999999):
            jobs += [(f'{role} GET {p}', 'GET', p, token) for p in (f'attendance/sessions/{session}/roster/', f'attendance/sessions/{session}/reconcile/', f'timetable/sessions/{session}/')]
        jobs += [(f'{role} metrics {s}', 'GET', f'attendance/students/{s}/metrics/', token) for s in (1, 41, 95, 150, 200, 271, 999999)]
        jobs += [(f'{role} metrics by subject {s}', 'GET', f'attendance/students/{s}/metrics/?subject_id=2&threshold=90', token) for s in (1, 41)]
    jobs += [(f'anonymous GET {p}', 'GET', p, None) for p in lists[:3] + ['institutions/public/current/', 'attendance/sessions/12/roster/']]
    jobs += [('bad token', 'GET', 'auth/me/', 'f' * 64)]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda job: same(*job), jobs))


def run_writes(tokens, db):
    q = lambda sql, *a: db.execute(sql, a).fetchall()
    free = q("SELECT s.id, s.division_id, s.batch FROM timetable_lecturesession s LEFT JOIN attendance_attendancesessionstate st ON st.session_id = s.id "
             "WHERE s.faculty_id = 1 AND s.status = 'SCHEDULED' AND COALESCE(st.status, 'DRAFT') = 'DRAFT' ORDER BY s.id")
    lab = next(s for s in free if s[2])
    roster = [r[0] for r in q("SELECT id FROM students_student WHERE division_id = ? AND status = 'ACTIVE' AND batch = ? ORDER BY id", lab[1], lab[2])]
    outsider = q("SELECT id FROM students_student WHERE division_id = ? AND batch <> ? LIMIT 1", lab[1], lab[2])[0][0]
    marks = lambda ids, absent=(): [{'student_id': i, 'status': 'ABSENT' if i in absent else 'PRESENT'} for i in ids]
    me, other = tokens['nomfa'], tokens['faculty']
    submit = f'attendance/sessions/{lab[0]}/submit/'
    for name, body in {
        'other batch rejected': {'records': marks([outsider])}, 'duplicate rejected': {'records': marks([roster[0], roster[0]])},
        'bad status rejected': {'records': [{'student_id': roster[0], 'status': 'LATE'}]}, 'missing records': {'finalize': True}, 'bad mode': {'records': [], 'mode': 'X'},
    }.items():
        same(name, 'POST', submit, me, body)
    for role, token in tokens.items():
        if role != 'nomfa':
            same(f'{role} cannot mark', 'POST', submit, token, {'records': marks(roster), 'finalize': True})
    same('draft', 'POST', submit, me, {'records': marks(roster[:3], roster[:1]), 'structured_topic': 'Sockets – “intro” / π'})
    same('incomplete cannot finalize', 'POST', submit, me, {'records': marks(roster[:3]), 'finalize': True})
    key = str(uuid.uuid4())
    payload = {'idempotency_key': key, 'session_id': lab[0], 'records': marks(roster, roster[:4]), 'finalize': True, 'structured_topic': 'Größe / “π”', 'free_text_notes': 'line\nbreak'}
    same('sync finalizes', 'POST', 'sync/attendance/', me, payload)
    same('sync replay', 'POST', 'sync/attendance/', me, payload)
    same('sync key reuse with other payload', 'POST', 'sync/attendance/', me, {**payload, 'records': marks(roster)})
    same('sync replay by another user', 'POST', 'sync/attendance/', other, payload)
    same('sync after finalization', 'POST', 'sync/attendance/', me, {**payload, 'idempotency_key': str(uuid.uuid4())})
    same('submit after finalization', 'POST', submit, me, {'records': marks(roster)})
    same('initialize after finalization', 'POST', f'attendance/sessions/{lab[0]}/initialize/', me, {})
    same('sync unknown session', 'POST', 'sync/attendance/', me, {**payload, 'idempotency_key': str(uuid.uuid4()), 'session_id': 999999})
    cancelled = q("SELECT id FROM timetable_lecturesession WHERE faculty_id = 1 AND status = 'CANCELLED' LIMIT 1")
    if cancelled:
        same('sync cancelled session', 'POST', 'sync/attendance/', me, {**payload, 'idempotency_key': str(uuid.uuid4()), 'session_id': cancelled[0][0]})
    theory = q("SELECT s.id, s.division_id FROM timetable_lecturesession s WHERE s.faculty_id = 2 AND s.status = 'SCHEDULED' AND s.batch = '' ORDER BY s.id LIMIT 1")
    if theory:
        ids = [r[0] for r in q("SELECT id FROM students_student WHERE division_id = ? AND status = 'ACTIVE'", theory[0][1])]
        same('initialize', 'POST', f'attendance/sessions/{theory[0][0]}/initialize/', other, {'mode': 'MODE_2_ALL_ABSENT'})
        same('initialize twice', 'POST', f'attendance/sessions/{theory[0][0]}/initialize/', other, {})
        same('all absent finalizes and warns', 'POST', f'attendance/sessions/{theory[0][0]}/submit/', other, {'records': marks(ids, ids), 'finalize': True, 'mode': 'MODE_2_ALL_ABSENT'})


def run_auth():
    login = {'email': 'demo.hod@example.test', 'password': 'Demo@AMS2026!'}
    same('unknown email looks identical', 'POST', 'auth/otp/request/', None, {'email': 'nobody@example.test'})
    same('malformed email', 'POST', 'auth/otp/request/', None, {'email': 'nope'})
    same('wrong code', 'POST', 'auth/otp/verify/', None, {'email': 'demo.nomfa@example.test', 'otp': '000000'})
    same('wrong password', 'POST', 'auth/authenticator/start/', None, {**login, 'password': 'wrong'})
    same('no authenticator enrolled', 'POST', 'auth/authenticator/start/', None, {**login, 'email': 'demo.nomfa@example.test'})
    same('unknown ticket', 'POST', 'auth/mfa/verify/', None, {'mfa_ticket': 'x' * 40, 'code': '123456'})
    for name, base in (('django', DJANGO), ('php', PHP)):
        status, body, headers = call(base, 'POST', 'auth/otp/verify/', None, {'email': 'demo.nomfa@example.test', 'otp': '246810'})
        check(f'{name} email code login', status == 200 and body['user']['id'] == 1, body)
        cookies = headers.get_all('Set-Cookie') or []
        check(f'{name} session cookie is HttpOnly', any('ams_token' in c and 'httponly' in c.lower() for c in cookies), cookies)
        check(f'{name} code is single use', call(base, 'POST', 'auth/otp/verify/', None, {'email': 'demo.nomfa@example.test', 'otp': '246810'})[0] == 401)
        ticket = call(base, 'POST', 'auth/authenticator/start/', None, login)[1].get('mfa_ticket')
        code = totp()
        status, body, _ = call(base, 'POST', 'auth/mfa/verify/', None, {'mfa_ticket': ticket, 'code': code})
        check(f'{name} authenticator login', status == 200 and body['user']['role'] == 'HOD', body)
        ticket = call(base, 'POST', 'auth/authenticator/start/', None, login)[1].get('mfa_ticket')
        check(f'{name} authenticator code cannot be replayed', call(base, 'POST', 'auth/mfa/verify/', None, {'mfa_ticket': ticket, 'code': code})[0] == 401)
        check(f'{name} logout', call(base, 'POST', 'auth/logout/', body.get('token'), {})[0] == 200)
        check(f'{name} token revoked', call(base, 'GET', 'auth/me/', body.get('token'))[0] == 401)


def run_php_security(tokens):
    status, body, _ = call(PHP, 'POST', 'auth/otp/verify/', None, {'email': 'demo.mech@example.test', 'otp': '135791'})
    check('password-change code cannot log in', status == 401, body)
    cookie = {'Cookie': f'ams_token={tokens["nomfa"]}; csrftoken=abc'}
    check('cookie write without CSRF header', call(PHP, 'POST', 'notifications/read-all/', None, {}, cookie)[0] == 403)
    check('cookie write from foreign origin', call(PHP, 'POST', 'notifications/read-all/', None, {}, {**cookie, 'X-CSRFToken': 'abc', 'Origin': 'https://evil.example'})[0] == 403)
    check('cookie write with CSRF header', call(PHP, 'POST', 'notifications/read-all/', None, {}, {**cookie, 'X-CSRFToken': 'abc', 'Origin': 'http://localhost:5173'})[0] == 200)
    check('SQL injection in search', call(PHP, 'GET', "students/records/?search=%27%20OR%201%3D1--", tokens['admin'])[1].get('count') == 0)
    check('unported endpoint says so', call(PHP, 'GET', 'reports/department-summary/', tokens['admin'])[0] == 501)
    check('wrong method', call(PHP, 'DELETE', 'auth/me/', tokens['admin'])[0] == 405)
    check('faculty never see full PRN', all('prn' not in s for s in call(PHP, 'GET', 'students/records/', tokens['nomfa'])[1]['results']))
    for _ in range(6):
        last = call(PHP, 'POST', 'auth/authenticator/start/', None, {'email': 'demo.principal@example.test', 'password': 'wrong'})
    check('password guessing is rate limited', last[0] == 429, last[1])


def main():
    work = pathlib.Path(tempfile.mkdtemp(prefix='ams-parity-'))
    django_db, php_db = work / 'django.sqlite3', work / 'php.sqlite3'
    db, tokens = prepare(django_db)
    target = sqlite3.connect(php_db)
    db.backup(target)
    target.close()
    env = {**os.environ, 'DEBUG': 'True', 'SECRET_KEY': SECRET, 'SQLITE_DB_NAME': str(django_db), 'DATABASE_URL': '', 'EMAIL_PROVIDER': 'console',
           'NOTIFICATION_DISPATCH_MODE': 'polling', 'MFA_ENCRYPTION_KEY': os.environ.get('MFA_ENCRYPTION_KEY', '')}
    # Authenticator secrets in dev.sqlite3 are encrypted with a key derived from the developer's SECRET_KEY.
    for line in (BACKEND / '.env').read_text().splitlines():
        if line.startswith(('SECRET_KEY=', 'MFA_ENCRYPTION_KEY=')):
            env[line.split('=')[0]] = line.split('=', 1)[1]
    log = open(work / 'django.log', 'w')
    django = subprocess.Popen([sys.executable, 'manage.py', 'runserver', '127.0.0.1:8101', '--noreload'], cwd=BACKEND, env=env, stdout=log, stderr=log)
    container = 'ams-php-parity'
    docker = lambda *args: subprocess.run(['docker', *args], check=True, capture_output=True, text=True).stdout
    try:
        docker('create', '--name', container, '-p', '127.0.0.1:8102:8000', '--user', 'root', '-e', 'DEBUG=True',
               '-e', f'SECRET_KEY={env["SECRET_KEY"]}', '-e', f'MFA_ENCRYPTION_KEY={env["MFA_ENCRYPTION_KEY"]}', '-e', 'SQLITE_PATH=/data/php.sqlite3', '--entrypoint', 'sh', 'ams-php',
               '-c', 'chown -R www-data /data && exec apache2-foreground')
        (work / 'data').mkdir()
        php_db.rename(work / 'data' / 'php.sqlite3')
        docker('cp', str(work / 'data'), f'{container}:/data')
        docker('start', container)
        for base in (DJANGO, PHP):
            for _ in range(30):
                try:
                    if call(base, 'GET', 'health/', timeout=2)[0] == 200:
                        break
                except OSError:
                    pass
                time.sleep(0.5)
            else:
                print(subprocess.run(['docker', 'logs', container], capture_output=True, text=True).stderr[-1500:])
                raise SystemExit(f'{base} did not start; see {work}')
        for phase, args in ((run_reads, (tokens,)), (run_writes, (tokens, db)), (run_auth, ())):
            started = time.time()
            phase(*args)
            print(f'{phase.__name__}: {time.time() - started:.0f}s', flush=True)
        docker('cp', f'{container}:/data/.', str(work / 'after'))
        after = sqlite3.connect(work / 'after' / 'php.sqlite3')
        d, p = written_rows(db), written_rows(after)
        for name in d:
            extra_d, extra_p = [r for r in d[name] if r not in p[name]], [r for r in p[name] if r not in d[name]]
            check(f'rows written: {name}', not extra_d and not extra_p and len(d[name]) == len(p[name]), f'django only {extra_d[:2]} php only {extra_p[:2]}')
        run_php_security(tokens)
        errors = [line for line in subprocess.run(['docker', 'logs', container], capture_output=True, text=True).stderr.splitlines() if 'INCIDENT' in line or 'PHP ' in line]
        check('no PHP warnings or errors logged', not errors, errors[:3])
        after.close()
    finally:
        subprocess.run(['docker', 'rm', '-f', container], capture_output=True)
        django.terminate()
    print(f'{passed} passed, {len(failures)} failed')
    for failure in failures[:40]:
        print('FAIL', failure[:600])
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
